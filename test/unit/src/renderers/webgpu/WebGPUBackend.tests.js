import { mrt, vec4 } from 'three/tsl';
import { BundleGroup, Color, HalfFloatType, IndirectStorageBufferAttribute, InstancedMesh, Matrix4, MeshBasicNodeMaterial, NodeMaterial, OrthographicCamera, PlaneGeometry, QuadMesh, RenderTarget, Scene, UnsignedByteType } from 'three/webgpu';
import { getSharedRenderer } from '../../nodes/tsl/gpu-test-utils.js';

export default QUnit.module( 'Renderers', () => {

	QUnit.module( 'WebGPU', () => {

		QUnit.module( 'WebGPUBackend', () => {

			for ( const bundled of [ false, true ] ) {

				QUnit.test( 'Indirect draw arguments refresh [' + ( bundled ? 'bundle' : 'direct' ) + ']', async ( assert ) => {

					const renderer = await getSharedRenderer( 'webgpu' );

					if ( renderer === null || renderer.backend.isWebGPUBackend !== true ) {

						assert.ok( true, 'SKIPPED: WebGPU is not available.' );
						return;

					}

					const target = new RenderTarget( 32, 16, { depthBuffer: false } );
					const geometry = new PlaneGeometry( 0.7, 0.7 );
					const material = new MeshBasicNodeMaterial( { color: 0xffffff, toneMapped: false } );
					const object = new InstancedMesh( geometry, material, 2 );
					const indirect = new IndirectStorageBufferAttribute( new Uint32Array( [ 6, 1, 0, 0, 0 ] ), 1 );
					const scene = new Scene();
					const camera = new OrthographicCamera( - 2, 2, 1, - 1, 0.1, 10 );

					object.frustumCulled = false;
					object.setMatrixAt( 0, new Matrix4().makeTranslation( - 1, 0, 0 ) );
					object.setMatrixAt( 1, new Matrix4().makeTranslation( 1, 0, 0 ) );
					object.instanceMatrix.needsUpdate = true;
					camera.position.z = 2;
					geometry.setIndirect( indirect );

					if ( bundled ) {

						const group = new BundleGroup();
						group.static = false;
						group.add( object );
						scene.add( group );

					} else {

						scene.add( object );

					}

					const previousTarget = renderer.getRenderTarget();
					const previousColor = renderer.getClearColor( new Color() );
					const previousAlpha = renderer.getClearAlpha();

					try {

						renderer.setClearColor( 0x000000, 1 );
						renderer.setRenderTarget( target );

						for ( const [ count, expected, message ] of [
							[ 1, [ 255, 0 ], 'Initial indirect arguments are applied.' ],
							[ 2, [ 255, 255 ], 'Updated indirect arguments increase the visible count.' ],
							[ 0, [ 0, 0 ], 'Zero indirect instances produce an empty image.' ]
						] ) {

							indirect.array[ 1 ] = count;
							indirect.needsUpdate = true;
							renderer.render( scene, camera );

							const pixels = await renderer.readRenderTargetPixelsAsync( target, 0, 0, 32, 16 );
							assert.deepEqual( [ pixels[ ( 8 * 32 + 8 ) * 4 ], pixels[ ( 8 * 32 + 24 ) * 4 ] ], expected, message );

						}

					} finally {

						renderer.setRenderTarget( previousTarget );
						renderer.setClearColor( previousColor, previousAlpha );
						geometry.setIndirect( null );
						indirect.dispose();
						object.dispose();
						geometry.dispose();
						material.dispose();
						target.dispose();

					}

				} );

			}

			QUnit.test( 'render pipelines honor the formats of all color attachments', async ( assert ) => {

				const renderer = await getSharedRenderer( 'webgpu' );

				if ( renderer === null || renderer.backend.isWebGPUBackend !== true ) {

					assert.ok( true, 'SKIPPED: WebGPU is not available.' );
					return;

				}

				// both targets share the format of the first attachment

				const targetA = new RenderTarget( 1, 1, { count: 2, type: UnsignedByteType, depthBuffer: false } );
				const targetB = new RenderTarget( 1, 1, { count: 2, type: UnsignedByteType, depthBuffer: false } );
				targetB.textures[ 1 ].type = HalfFloatType;

				const material = new NodeMaterial();
				material.fragmentNode = mrt( { output: vec4( 1 ), data: vec4( 0 ) } );

				const quad = new QuadMesh( material );
				const device = renderer.backend.device;

				device.pushErrorScope( 'validation' );

				for ( const target of [ targetA, targetB ] ) {

					target.textures[ 0 ].name = 'output';
					target.textures[ 1 ].name = 'data';

					renderer.setRenderTarget( target );
					quad.render( renderer );

				}

				const error = await device.popErrorScope();

				assert.strictEqual( error, null, 'No validation error.' );

				renderer.setRenderTarget( null );
				targetA.dispose();
				targetB.dispose();
				material.dispose();

			} );

		} );

	} );

} );
