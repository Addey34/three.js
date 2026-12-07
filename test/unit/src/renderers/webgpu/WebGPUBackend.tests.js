import { ivec2, mrt, textureLoad, uniform, vec4 } from 'three/tsl';
import { ExternalTexture, HalfFloatType, NearestFilter, NodeMaterial, QuadMesh, RenderTarget, UnsignedByteType } from 'three/webgpu';
import WebGPUUtils from '../../../../../src/renderers/webgpu/utils/WebGPUUtils.js';
import { getSharedRenderer } from '../../nodes/tsl/gpu-test-utils.js';

export default QUnit.module( 'Renderers', () => {

	QUnit.module( 'WebGPU', () => {

		QUnit.module( 'WebGPUBackend', () => {

			QUnit.test( 'external GPU texture sample metadata', ( assert ) => {

				const utils = new WebGPUUtils( null );
				const texture = new ExternalTexture();

				assert.deepEqual( utils.getTextureSampleData( texture ), { samples: 1, primarySamples: 1, isMSAA: false }, 'Empty external texture.' );

				texture.sourceTexture = { sampleCount: 1 };

				assert.deepEqual( utils.getTextureSampleData( texture ), { samples: 1, primarySamples: 1, isMSAA: false }, 'Single-sample external texture.' );

				texture.sourceTexture = { sampleCount: 4 };

				assert.deepEqual( utils.getTextureSampleData( texture ), { samples: 4, primarySamples: 4, isMSAA: false }, 'Multisampled external texture.' );

			} );

			QUnit.test( 'load individual samples of an external GPU texture', async ( assert ) => {

				const renderer = await getSharedRenderer( 'webgpu' );

				if ( renderer === null || renderer.backend.isWebGPUBackend !== true || renderer.backend.compatibilityMode === true ) {

					assert.ok( true, 'SKIPPED: native WebGPU is not available.' );
					return;

				}

				const device = renderer.backend.device;
				const previousTarget = renderer.getRenderTarget();
				const source = device.createTexture( {
					size: [ 8, 8 ],
					format: 'rgba8unorm',
					sampleCount: 4,
					usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
				} );
				const external = new ExternalTexture( source );
				external.image = { width: 8, height: 8, depth: 1 };
				external.generateMipmaps = false;
				external.minFilter = NearestFilter;
				external.magFilter = NearestFilter;

				const target = new RenderTarget( 8, 8, { depthBuffer: false } );
				const material = new NodeMaterial();
				const index = uniform( 0, 'uint' );
				material.fragmentNode = textureLoad( external, ivec2( 3, 3 ), index );
				const quad = new QuadMesh( material );

				device.pushErrorScope( 'validation' );

				try {

					const samples = renderer.backend.utils.getTextureSampleData( external ).primarySamples;
					assert.strictEqual( samples, 4, 'Shader binding uses four samples.' );

					// Avoid submitting an invalid binding on the original engine.
					if ( samples !== 4 ) return;

					const shader = device.createShaderModule( { code: `
						@vertex fn vs( @builtin(vertex_index) i: u32 ) -> @builtin(position) vec4f {
							var positions = array<vec2f, 3>( vec2f( -1, -1 ), vec2f( 3, -1 ), vec2f( -1, 3 ) );
							return vec4f( positions[ i ], 0, 1 );
						}
						@fragment fn fs( @builtin(sample_index) i: u32 ) -> @location(0) vec4f {
							return vec4f( f32( i + 1u ) / 5.0, 0, 0, 1 );
						}
					` } );

					const pipeline = device.createRenderPipeline( {
						layout: 'auto',
						vertex: { module: shader, entryPoint: 'vs' },
						fragment: { module: shader, entryPoint: 'fs', targets: [ { format: 'rgba8unorm' } ] },
						multisample: { count: 4 }
					} );
					const encoder = device.createCommandEncoder();
					const pass = encoder.beginRenderPass( { colorAttachments: [ {
						view: source.createView(),
						loadOp: 'clear',
						storeOp: 'store',
						clearValue: { r: 0, g: 0, b: 0, a: 1 }
					} ] } );
					pass.setPipeline( pipeline );
					pass.draw( 3 );
					pass.end();
					device.queue.submit( [ encoder.finish() ] );

					renderer.setRenderTarget( target );

					for ( let i = 0; i < 4; i ++ ) {

						index.value = i;
						quad.render( renderer );
						const pixels = await renderer.readRenderTargetPixelsAsync( target, 3, 3, 1, 1 );

						assert.deepEqual( Array.from( pixels ).slice( 0, 4 ), [ 51 * ( i + 1 ), 0, 0, 255 ], 'Sample ' + i + '.' );

					}

				} finally {

					const error = await device.popErrorScope();
					assert.strictEqual( error, null, 'No GPU validation error.' );
					renderer.setRenderTarget( previousTarget );
					material.dispose();
					external.dispose();
					target.dispose();
					source.destroy();

				}

			} );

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
