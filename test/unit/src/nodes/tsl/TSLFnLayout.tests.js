import { Fn, context, float, positionLocal, struct, texture, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { Mesh, MeshBasicNodeMaterial, OrthographicCamera, PlaneGeometry, RenderTarget, Scene } from 'three/webgpu';
import { DataTexture } from '../../../../../src/textures/DataTexture.js';
import { getSharedRenderer, gpuTest } from './gpu-test-utils.js';

// The code of a Fn() with a layout is shared by the shaders of a backend. Uniforms and
// textures that the function reads are declared and named per shader, so each of the
// shaders below has to get its own working copy of the function.

const scale = uniform( 3 );
const offset = uniform( 0.5 );

const scaleByUniforms = Fn( ( [ x ] ) => x.mul( scale ).add( offset ) ).setLayout( {
	name: 'scaleByUniforms',
	type: 'float',
	inputs: [ { name: 'x', type: 'float' } ]
} );

const lookup = new DataTexture( new Uint8Array( [ 51, 102, 153, 255 ] ), 1, 1 );
lookup.needsUpdate = true;

const sampleLookup = Fn( ( [ p ] ) => texture( lookup, p ).level( 0 ).x ).setLayout( {
	name: 'sampleLookup',
	type: 'float',
	inputs: [ { name: 'p', type: 'vec2' } ]
} );

export default QUnit.module( 'Nodes', () => {

	QUnit.module( 'TSL', () => {

		QUnit.module( 'Fn() layouts', () => {

			for ( const backend of [ 'webgpu', 'webgl' ] ) {

				QUnit.test( 'Shared struct layout members across shader stages [' + backend + ']', async ( assert ) => {

					const renderer = await getSharedRenderer( backend );

					if ( renderer === null || ( backend === 'webgpu' && renderer.backend.isWebGPUBackend !== true ) ) {

						assert.ok( true, 'SKIPPED: backend unavailable.' );
						return;

					}

					const previousTarget = renderer.getRenderTarget();
					const target = new RenderTarget( 16, 16, { depthBuffer: false } );
					const geometry = new PlaneGeometry( 2, 2 );
					const scene = new Scene();
					const camera = new OrthographicCamera( - 1, 1, 1, - 1, 0.1, 10 );

					camera.position.z = 2;

					try {

						renderer.setRenderTarget( target );

						for ( const wrapper of [ 'direct', 'context', 'variable' ] ) {

							const Params = struct( { tint: 'vec3', scale: 'float' }, 'SharedLayoutParams' );
							const tint = Fn( ( [ p ] ) => p.get( 'tint' ).zyx.mul( p.get( 'scale' ) ) ).setLayout( {
								name: 'sharedLayoutTint',
								type: 'vec3',
								inputs: [ { name: 'p', type: 'SharedLayoutParams' } ]
							} );

							for ( const crossStage of [ true, false ] ) {

								const material = new MeshBasicNodeMaterial();
								const mesh = new Mesh( geometry, material );

								try {

									const value = crossStage ? vec3( 1, 0.5, 0.25 ) : vec3( 0.25, 0.5, 1 );
									const params = Params( uniform( value ), uniform( 1 ) );
									const input = wrapper === 'context' ? context( params, {} ) : wrapper === 'variable' ? params.toVar() : params;

									material.fragmentNode = vec4( tint( input ), 1 );

									if ( crossStage ) material.positionNode = positionLocal.add( input.get( 'tint' ).mul( 0 ) );

									scene.add( mesh );
									renderer.render( scene, camera );

									const pixels = Array.from( await renderer.readRenderTargetPixelsAsync( target, 8, 8, 1, 1 ) ).slice( 0, 4 );
									const expected = crossStage ? [ 64, 128, 255, 255 ] : [ 255, 128, 64, 255 ];

									assert.pushResult( {
										result: pixels.length === 4 && pixels.every( ( value, i ) => Math.abs( value - expected[ i ] ) <= 2 ),
										actual: pixels,
										expected,
										message: wrapper + ( crossStage ? ' cross-stage' : ' reused function' )
									} );

								} finally {

									scene.remove( mesh );
									material.dispose();

								}

							}

						}

					} finally {

						renderer.setRenderTarget( previousTarget );
						geometry.dispose();
						target.dispose();

					}

				} );

			}

			gpuTest( 'A layout function reads uniforms', ( { assert } ) => {

				assert.closeAbs( scaleByUniforms( float( 2 ) ), float( 6.5 ), 1e-6, '2 * 3 + 0.5' );

			} );

			gpuTest( 'A layout function reads uniforms in another shader', ( { assert } ) => {

				// a uniform of this shader only, so the shared uniforms are numbered differently than in the first shader

				const other = uniform( 7 );

				assert.closeAbs( float( 1 ).mul( other ), float( 7 ), 1e-6, 'the uniform of this shader' );
				assert.closeAbs( scaleByUniforms( float( 4 ) ), float( 12.5 ), 1e-6, '4 * 3 + 0.5' );

			} );

			gpuTest( 'A layout function samples a texture', ( { assert } ) => {

				assert.closeAbs( sampleLookup( vec2( 0.5 ) ), float( 0.2 ), 1e-3, 'red channel of the texel' );

			} );

			gpuTest( 'A layout function samples a texture in another shader', ( { assert } ) => {

				assert.closeAbs( scaleByUniforms( float( 0 ) ), float( 0.5 ), 1e-6, 'the uniforms come first in this shader' );
				assert.closeAbs( sampleLookup( vec2( 0.5 ) ), float( 0.2 ), 1e-3, 'red channel of the texel' );

			} );

		} );

	} );

} );
