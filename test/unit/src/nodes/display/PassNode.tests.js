import { HalfFloatType, UnsignedByteType } from '../../../../../src/constants.js';
import { PerspectiveCamera } from '../../../../../src/cameras/PerspectiveCamera.js';
import { Scene } from '../../../../../src/scenes/Scene.js';
import { pass } from '../../../../../src/nodes/display/PassNode.js';

import { Color, DepthTexture, RenderTarget } from 'three/webgpu';
import { getSharedRenderer } from '../tsl/gpu-test-utils.js';

export default QUnit.module( 'Nodes', () => {

	QUnit.module( 'Display', () => {

		QUnit.module( 'PassNode', () => {

			QUnit.test( 'output type', ( assert ) => {

				const renderer = { samples: 0, reversedDepthBuffer: false, getOutputBufferType: () => HalfFloatType };
				const scene = new Scene();
				const camera = new PerspectiveCamera();

				const defaultPass = pass( scene, camera );
				defaultPass.setup( { renderer } );

				assert.strictEqual( defaultPass.renderTarget.texture.type, HalfFloatType, 'Defaults to the output buffer type of the renderer.' );

				const bytePass = pass( scene, camera, { type: UnsignedByteType } );
				bytePass.setup( { renderer } );

				assert.strictEqual( bytePass.renderTarget.texture.type, UnsignedByteType, 'Honors the type option.' );

			} );

			for ( const backend of [ 'webgpu', 'webgl' ] ) {

				QUnit.test( `Disposes both history textures without disposing borrowed depth [${ backend }]`, async ( assert ) => {

					const renderer = await getSharedRenderer( backend );

					if ( renderer === null || ( backend === 'webgpu' && renderer.backend.isWebGPUBackend !== true ) ) {

						assert.ok( true, 'SKIPPED: Required backend is not available.' );
						return;

					}

					const scene = new Scene();
					scene.background = new Color( 0xff0000 );
					const camera = new PerspectiveCamera();
					const previousTarget = renderer.getRenderTarget();
					const tracked = texture => renderer.info.memoryMap.has( texture );

					for ( const borrowed of [ false, true ] ) {

						for ( const frames of [ 2, 3 ] ) {

							const depth = borrowed ? new DepthTexture( 4, 4 ) : null;
							const owner = borrowed ? new RenderTarget( 4, 4, { depthTexture: depth } ) : null;
							const options = { samples: 0, type: UnsignedByteType };

							if ( borrowed ) options.depthTexture = depth;

							const scenePass = pass( scene, camera, options );
							scenePass.setSize( 4, 4 );

							const color = scenePass.getTextureNode().value;
							const previousColor = scenePass.getPreviousTextureNode().value;
							const currentDepth = scenePass.getTextureNode( 'depth' ).value;
							const previousDepth = scenePass.getPreviousTextureNode( 'depth' ).value;
							const owned = [ color, previousColor, previousDepth ];

							if ( ! borrowed ) owned.push( currentDepth );

							try {

								if ( owner ) {

									renderer.setRenderTarget( owner );
									renderer.render( scene, camera );
									assert.strictEqual( previousDepth.renderTarget, scenePass.renderTarget, 'The cloned depth belongs to the pass.' );

								}

								renderer.setRenderTarget( scenePass.renderTarget );

								for ( let i = 0; i < frames; i ++ ) {

									scenePass.toggleTexture( 'output' );
									scenePass.toggleTexture( 'depth' );
									renderer.render( scene, camera );

								}

								assert.ok( owned.every( tracked ), 'Both sides of the history are allocated.' );

								renderer.setRenderTarget( null );
								scenePass.dispose();

								assert.ok( owned.every( texture => ! tracked( texture ) ), `All owned history textures are released after ${ frames } frames.` );

								if ( owner ) {

									assert.strictEqual( depth.renderTarget, owner, 'The borrowed texture retains its owner.' );
									assert.ok( tracked( depth ), 'The borrowed texture stays allocated.' );

								}

							} finally {

								renderer.setRenderTarget( null );
								scenePass.dispose();

								// Also clean up when running against an implementation with the leak.
								for ( const texture of owned ) texture.dispose();

								if ( owner ) owner.dispose();

								renderer.setRenderTarget( previousTarget );

							}

						}

					}

				} );

			}

		} );

	} );

} );
