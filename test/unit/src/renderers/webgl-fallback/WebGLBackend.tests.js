import { Color, DepthTexture, Mesh, MeshBasicNodeMaterial, OrthographicCamera, PlaneGeometry, RenderTarget, Scene } from 'three/webgpu';
import { getSharedRenderer } from '../../nodes/tsl/gpu-test-utils.js';

export default QUnit.module( 'Renderers', () => {

	QUnit.module( 'WebGLBackend', () => {

		for ( const operation of [ 'render', 'clear' ] ) {

			QUnit.test( `Shared depth fallback preserves current color [${ operation }]`, async ( assert ) => {

				const renderer = await getSharedRenderer( 'webgl' );

				if ( renderer === null ) {

					assert.ok( true, 'SKIPPED: WebGL2 is not available.' );
					return;

				}

				const backend = renderer.backend;
				const gl = backend.gl;
				const samples = 4;
				const depth = new DepthTexture( 16, 16 );
				const target = new RenderTarget( 16, 16, { samples, depthTexture: depth } );
				const owner = new RenderTarget( 16, 16, { samples, depthTexture: new DepthTexture( 16, 16 ) } );

				const previousTarget = renderer.getRenderTarget();
				const previousColor = renderer.getClearColor( new Color() );
				const previousAlpha = renderer.getClearAlpha();
				const scene = new Scene();
				scene.background = new Color();
				const camera = new OrthographicCamera( - 1, 1, 1, - 1, 0.1, 10 );
				camera.position.z = 2;
				const geometry = new PlaneGeometry( 2, 2 );
				const material = new MeshBasicNodeMaterial();
				scene.add( new Mesh( geometry, material ) );

				try {

					if ( backend._useMultisampledExtension( target ) || gl.getParameter( gl.MAX_SAMPLES ) < samples ) {

						assert.ok( true, 'SKIPPED: Explicit four-sample resolve is not available.' );
						return;

					}

					renderer.setRenderTarget( owner );
					renderer.render( scene, camera );

					const colors = [ [ 1, 0, 0 ], [ 0, 1, 0 ], [ 0, 0, 1 ], [ 1, 1, 0 ] ];

					for ( let i = 0; i < colors.length; i ++ ) {

						target.depthTexture = i % 2 === 0 ? depth : owner.depthTexture;
						renderer.setRenderTarget( target );

						const color = new Color().setRGB( ...colors[ i ] );

						if ( operation === 'clear' ) {

							renderer.setClearColor( color, 1 );
							renderer.clear( true, true, false );

						} else {

							material.color.copy( color );
							scene.background.copy( color );
							renderer.render( scene, camera );

						}

						const pixel = Array.from( await renderer.readRenderTargetPixelsAsync( target, 8, 8, 1, 1 ) );
						const expected = [ ...colors[ i ].map( value => 255 * value ), 255 ];

						assert.deepEqual( pixel, expected, `Current color survives the depth attachment change on frame ${ i }.` );
						assert.strictEqual( target.samples, samples, 'Requested samples remain unchanged.' );

					}

				} finally {

					renderer.setRenderTarget( null );
					target.depthTexture = depth;
					target.dispose();
					owner.dispose();
					geometry.dispose();
					material.dispose();
					renderer.setClearColor( previousColor, previousAlpha );
					renderer.setRenderTarget( previousTarget );

				}

			} );

		}

	} );

} );
