import { RenderPipeline, RenderTarget } from 'three/webgpu';
import { rtt, step, uv, vec4 } from 'three/tsl';
import { bilateralBlur } from '../../../../examples/jsm/tsl/display/BilateralBlurNode.js';
import { getSharedRenderer } from '../../src/nodes/tsl/gpu-test-utils.js';

export default QUnit.module( 'Addons', () => {

	QUnit.module( 'TSL', () => {

		QUnit.module( 'BilateralBlurNode', () => {

			for ( const backend of [ 'webgpu', 'webgl' ] ) {

				QUnit.test( 'Blurs both axes of an immutable RTT [' + backend + ']', async assert => {

					const renderer = await getSharedRenderer( backend );

					if ( renderer === null || ( backend === 'webgpu' && renderer.backend.isWebGPUBackend !== true ) ) {

						assert.ok( true, 'SKIPPED: backend unavailable.' );
						return;

					}

					const target = new RenderTarget( 16, 16, { depthBuffer: false } );
					const previousTarget = renderer.getRenderTarget();
					const input = rtt( vec4( step( 0.5, uv().x ), step( 0.5, uv().y ), 0, 1 ), 16, 16 );
					const effect = bilateralBlur( input, null, 1, 10 );
					const pipeline = new RenderPipeline( renderer, effect );

					try {

						renderer.setRenderTarget( target );
						renderer._nodes.nodeFrame.update();
						pipeline.render();

						const pixels = await renderer.readRenderTargetPixelsAsync( target, 0, 0, 16, 16 );

						assert.strictEqual( pixels.length, 16 * 16 * 4, 'Complete image readback.' );
						assert.strictEqual( input.value, input.renderTarget.texture, 'The source RTT retains its texture.' );

						// Red varies along X, green along Y. The pixels next to
						// both edges must contain contributions from both sides.
						for ( const y of [ 7, 8 ] ) {

							for ( const x of [ 7, 8 ] ) {

								const offset = ( y * 16 + x ) * 4;
								const red = pixels[ offset ];
								const green = pixels[ offset + 1 ];

								assert.ok( red > 8 && red < 247, 'Horizontal edge softened at ' + x + ', ' + y + ': ' + red );
								assert.ok( green > 8 && green < 247, 'Vertical edge softened at ' + x + ', ' + y + ': ' + green );

							}

						}

					} finally {

						renderer.setRenderTarget( previousTarget );
						pipeline.dispose();
						effect.dispose();
						input.dispose();
						target.dispose();

					}

				} );

			}

		} );

	} );

} );
