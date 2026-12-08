import { Color, DepthTexture, HalfFloatType, Mesh, MeshBasicNodeMaterial, OrthographicCamera, PlaneGeometry, QuadMesh, RenderTarget, Scene, UnsignedByteType, Vector2 } from 'three/webgpu';
import { textureLoad, uniform, vec3 } from 'three/tsl';
import { getSharedRenderer } from './gpu-test-utils.js';

export default QUnit.module( 'Nodes', () => {

	QUnit.module( 'TSL', () => {

		QUnit.module( 'Multisampled color textures', () => {

			for ( const [ format, type ] of [ [ 'RGBA8', UnsignedByteType ], [ 'RGBA16F', HalfFloatType ] ] ) {

				QUnit.test( 'reads stored color samples (' + format + ')', async ( assert ) => {

					const renderer = await getSharedRenderer( 'webgpu' );

					if ( renderer === null || renderer.backend.isWebGPUBackend !== true ) {

						assert.ok( true, 'SKIPPED: WebGPU is not available.' );
						return;

					}

					const previousTarget = renderer.getRenderTarget();
					const previousFace = renderer.getActiveCubeFace();
					const previousLevel = renderer.getActiveMipmapLevel();
					const previousMRT = renderer.getMRT();
					const previousColor = renderer.getClearColor( new Color() );
					const previousAlpha = renderer.getClearAlpha();
					const previousAutoClear = renderer.autoClear;
					const geometry = new PlaneGeometry( 1.03125, 2 );
					const material = new MeshBasicNodeMaterial( { color: 0xffffff, toneMapped: false } );
					const mesh = new Mesh( geometry, material );
					const scene = new Scene();
					const camera = new OrthographicCamera( - 1, 1, 1, - 1, 0.1, 10 );
					const probe = new RenderTarget( 4, 4, { depthBuffer: false } );
					const resources = [];
					const device = renderer.backend.device;

					camera.position.z = 2;
					mesh.position.x = - 0.484375;
					scene.add( mesh );

					device.pushErrorScope( 'validation' );

					try {

						renderer.setMRT( null );
						renderer.setClearColor( 0, 1 );
						renderer.autoClear = true;

						for ( const resolveColorBuffer of [ true, false ] ) {

							const depth = new DepthTexture( 16, 16 );
							const target = new RenderTarget( 16, 16, { type, samples: 4, depthTexture: depth, resolveColorBuffer, storeMultisampledColorBuffer: true } );
							const coords = uniform( new Vector2( 2, 8 ), 'ivec2' );
							const sample = uniform( 0, 'int' );
							const readMaterial = new MeshBasicNodeMaterial( { toneMapped: false } );
							const color = textureLoad( target.texture, coords, resolveColorBuffer ? 0 : sample ).r;
							const depthValue = textureLoad( depth, coords, sample );

							readMaterial.colorNode = vec3( color, depthValue, 0.5 );
							const quad = new QuadMesh( readMaterial );
							resources.push( target, readMaterial );

							renderer.setRenderTarget( target );
							renderer.render( scene, camera );

							for ( const x of [ 2, 8, 14 ] ) {

								const colors = [];
								const coverage = [];
								const label = ( resolveColorBuffer ? 'Resolved' : 'Unresolved' ) + ', x=' + x;

								coords.value.set( x, 8 );

								for ( let i = 0; i < 4; i ++ ) {

									sample.value = i;
									renderer.setRenderTarget( probe );
									quad.render( renderer );

									const pixels = await renderer.readRenderTargetPixelsAsync( probe, 2, 2, 1, 1 );

									assert.ok( pixels.length === 4 && Math.abs( pixels[ 2 ] - 128 ) <= 2, label + ': valid shader output for sample ' + i + '.' );
									assert.ok( Math.abs( pixels[ 1 ] - 49 ) <= 2 || Math.abs( pixels[ 1 ] - 255 ) <= 2, label + ': valid depth for sample ' + i + '.' );
									colors.push( pixels[ 0 ] / 255 );
									coverage.push( pixels[ 1 ] < 128 ? 1 : 0 );

								}

								if ( x === 2 || x === 14 ) assert.ok( coverage.every( v => v === ( x === 2 ? 1 : 0 ) ), label + ': expected geometry coverage.' );

								const average = coverage.reduce( ( sum, v ) => sum + v, 0 ) / 4;

								assert.ok( colors.every( ( v, i ) => Math.abs( v - ( resolveColorBuffer ? average : coverage[ i ] ) ) <= 2 / 255 ), label + ': color agrees with per-sample depth coverage.' );

							}

						}

					} finally {

						renderer.setRenderTarget( previousTarget, previousFace, previousLevel );
						renderer.setMRT( previousMRT );
						renderer.setClearColor( previousColor, previousAlpha );
						renderer.autoClear = previousAutoClear;
						probe.dispose();
						geometry.dispose();
						material.dispose();

						for ( const resource of resources ) resource.dispose();

						const error = await device.popErrorScope();
						assert.strictEqual( error, null, 'No WebGPU validation error.' );

					}

				} );

			}

		} );

	} );

} );
