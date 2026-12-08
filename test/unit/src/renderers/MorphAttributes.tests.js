import { WebGLRenderer, WebGLRenderTarget } from 'three';
import { WebGPURenderer, MeshBasicMaterial, MeshBasicNodeMaterial, MeshNormalMaterial, Mesh, PlaneGeometry, Float32BufferAttribute, Scene, OrthographicCamera, RenderTarget } from 'three/webgpu';

export default QUnit.module( 'Renderers', () => {

	QUnit.module( 'Independent morph attributes', () => {

		for ( const [ backend, kind ] of [ [ 'webgpu', 'color' ], [ 'webgl', 'color' ], [ 'classic', 'color' ], [ 'classic', 'normal' ] ] ) {

			QUnit.test( backend + ' ' + kind + ' without position morphs', async ( assert ) => {

				const classic = backend === 'classic';
				const canvas = document.createElement( 'canvas' );
				const context = classic ? canvas.getContext( 'webgl2' ) : null;

				if ( classic && context === null ) {

					assert.ok( true, 'SKIPPED: WebGL2 is not available.' );
					return;

				}

				const renderer = classic ? new WebGLRenderer( { canvas, context, antialias: false } ) : new WebGPURenderer( { canvas, antialias: false, forceWebGL: backend === 'webgl' } );
				const geometries = [];
				const materials = [];
				let target;

				try {

					if ( ! classic ) {

						await renderer.init();

						if ( backend === 'webgpu' ? renderer.backend.isWebGPUBackend !== true : renderer.backend.isWebGLBackend !== true ) {

							assert.ok( true, 'SKIPPED: requested backend is not available.' );
							return;

						}

					}

					renderer.setSize( 16, 16, false );
					renderer.setClearColor( 0, 1 );
					target = classic ? new WebGLRenderTarget( 16, 16, { depthBuffer: false } ) : new RenderTarget( 16, 16, { depthBuffer: false } );

					const camera = new OrthographicCamera( - 1, 1, 1, - 1, 0.1, 10 );
					camera.position.z = 2;

					const from = kind === 'normal' ? [ 0, 0, 1 ] : [ 0.2, 0.1, 0.3 ];
					const to = kind === 'normal' ? [ 1, 0, 0 ] : [ 0.7, 0.6, 0.1 ];
					const weights = [ 0, 0.5, 1, 0 ];

					function make( weight, relative, morphed ) {

						const geometry = new PlaneGeometry();
						geometries.push( geometry );
						const count = geometry.attributes.position.count;
						const attribute = values => new Float32BufferAttribute( Array.from( { length: count }, () => values ).flat(), 3 );

						geometry.setAttribute( kind, attribute( morphed ? from : from.map( ( value, i ) => value + weight * ( to[ i ] - value ) ) ) );

						if ( morphed ) {

							geometry.morphTargetsRelative = relative;
							geometry.morphAttributes[ kind ] = [ attribute( relative ? to.map( ( value, i ) => value - from[ i ] ) : to ) ];

						}

						const material = kind === 'normal' ? new MeshNormalMaterial( { toneMapped: false } ) : new ( classic ? MeshBasicMaterial : MeshBasicNodeMaterial )( { vertexColors: true, toneMapped: false } );
						materials.push( material );

						const mesh = new Mesh( geometry, material );
						mesh.frustumCulled = false;
						const scene = new Scene();
						scene.add( mesh );

						return { scene, mesh };

					}

					async function render( scene ) {

						renderer.setRenderTarget( target );
						renderer.render( scene, camera );

						if ( classic ) {

							const pixels = new Uint8Array( 16 * 16 * 4 );
							renderer.readRenderTargetPixels( target, 0, 0, 16, 16, pixels );
							return pixels;

						}

						return await renderer.readRenderTargetPixelsAsync( target, 0, 0, 16, 16 );

					}

					const references = [];

					for ( const weight of weights ) references.push( await render( make( weight, false, false ).scene ) );

					assert.ok( references[ 0 ].some( ( value, i ) => Math.abs( value - references[ 2 ][ i ] ) > 10 ), 'Reference must visibly change.' );

					for ( const relative of [ false, true ] ) {

						const actual = make( 0, relative, true );
						assert.strictEqual( actual.mesh.geometry.morphAttributes.position, undefined, 'No position morph target.' );
						assert.strictEqual( actual.mesh.morphTargetInfluences.length, 1, 'One morph influence.' );

						for ( let i = 0; i < weights.length; i ++ ) {

							actual.mesh.morphTargetInfluences[ 0 ] = weights[ i ];
							const pixels = await render( actual.scene );
							const expected = references[ i ];

							assert.ok( pixels.length === expected.length && pixels.every( ( value, j ) => Math.abs( value - expected[ j ] ) <= 2 ), 'Morph pixels match baked geometry: relative=' + relative + ', weight=' + weights[ i ] );

						}

					}

				} catch ( error ) {

					assert.ok( false, 'Independent morph render failed: ' + error.message );

				} finally {

					if ( target ) renderer.setRenderTarget( null );
					for ( const geometry of geometries ) geometry.dispose();
					for ( const material of materials ) material.dispose();
					if ( target ) target.dispose();
					await renderer.dispose();

				}

			} );

		}

	} );

} );
