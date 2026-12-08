import { Mesh, MeshBasicNodeMaterial, OrthographicCamera, PlaneGeometry, RenderTarget, Scene } from 'three/webgpu';
import { Fn, positionLocal, uniform } from 'three/tsl';
import { diffuseColor } from '../../../../../src/nodes/core/PropertyNode.js';
import { getSharedRenderer } from './gpu-test-utils.js';

export default QUnit.module( 'Nodes', () => {

	QUnit.module( 'TSL', () => {

		QUnit.module( 'Custom uniform refresh', () => {

			for ( const backend of [ 'webgpu', 'webgl' ] ) {

				for ( const stage of [ 'vertex', 'fragment' ] ) {

					QUnit.test( 'updates shared material uniforms (' + backend + ', ' + stage + ')', async ( assert ) => {

						const renderer = await getSharedRenderer( backend );

						if ( renderer === null || ( backend === 'webgpu' ? renderer.backend.isWebGPUBackend !== true : renderer.backend.isWebGLBackend !== true ) ) {

							assert.ok( true, 'SKIPPED: requested backend is not available.' );
							return;

						}

						const target = new RenderTarget( 64, 32, { depthBuffer: false } );
						const camera = new OrthographicCamera( - 2, 2, 1, - 1, 0.1, 10 );
						camera.position.z = 2;

						const previousTarget = renderer.getRenderTarget();
						const geometry = new PlaneGeometry();
						const materials = [];

						function addMesh( scene, material, slot ) {

							const mesh = new Mesh( geometry, material );
							mesh.position.x = slot === 0 ? - 1 : 1;
							mesh.renderOrder = slot;
							mesh.frustumCulled = false;
							scene.add( mesh );

							return mesh;

						}

						async function read( scene ) {

							renderer.render( scene, camera );

							return renderer.readRenderTargetPixelsAsync( target, 0, 0, 64, 32 );

						}

						try {

							renderer.setRenderTarget( target );

							for ( const callback of [ false, true ] ) {

								const label = callback ? 'Object callback' : 'Direct value';
								const gain = uniform( 0.5 );
								let callbackCalls = 0;
								let setupCalls = 0;

								if ( callback ) gain.onObjectUpdate( ( { object } ) => {

									callbackCalls ++;
									return object.userData.gain;

								} );

								const transform = Fn( () => {

									positionLocal.mulAssign( gain );

								}, 'void' );

								class TestMaterial extends MeshBasicNodeMaterial {

									customProgramCacheKey() {

										return super.customProgramCacheKey() + ':uniformRefresh:' + stage + ':' + callback;

									}

									setupPosition( builder ) {

										const result = super.setupPosition( builder );

										if ( stage === 'vertex' ) {

											setupCalls ++;
											transform();

										}

										return result;

									}

									setupDiffuseColor( builder ) {

										super.setupDiffuseColor( builder );

										if ( stage === 'fragment' ) {

											setupCalls ++;
											diffuseColor.rgb.mulAssign( gain );

										}

									}

								}

								const reference = new Scene();
								const actual = new Scene();
								const material = new TestMaterial( { toneMapped: false } );
								materials.push( material );

								const meshes = [ addMesh( actual, material, 0 ), addMesh( actual, material, 1 ) ];
								const referenceMeshes = [];

								for ( let i = 0; i < 2; i ++ ) {

									const referenceMaterial = new MeshBasicNodeMaterial( { toneMapped: false } );
									materials.push( referenceMaterial );
									referenceMeshes.push( addMesh( reference, referenceMaterial, i ) );

								}

								const values = [[ 0.5, 0.75 ], [ 0.75, 0.25 ], [ 0.25, 0.5 ], [ 0.5, 0.75 ]];
								const references = [];

								for ( const pair of values ) {

									for ( let i = 0; i < 2; i ++ ) {

										const value = pair[ callback ? i : 0 ];

										if ( stage === 'vertex' ) referenceMeshes[ i ].scale.setScalar( value );
										else referenceMeshes[ i ].material.color.setRGB( value, value, value );

									}

									references.push( await read( reference ) );

								}

								assert.ok( references[ 0 ].some( ( value, i ) => Math.abs( value - references[ 1 ][ i ] ) > 2 ), label + ': reference changes.' );

								for ( const [ index, pair ] of values.entries() ) {

									gain.value = pair[ 0 ];

									for ( let i = 0; i < 2; i ++ ) meshes[ i ].userData.gain = pair[ i ];

									const pixels = await read( actual );
									const expected = references[ index ];

									assert.ok( pixels.length === 8192 && expected.length === pixels.length && pixels.every( ( value, i ) => Math.abs( value - expected[ i ] ) <= 2 ), label + ': correct pixels at frame ' + index + '.' );

								}

								assert.strictEqual( setupCalls, 1, label + ': shader compiled once.' );

								if ( callback ) assert.strictEqual( callbackCalls, 8, label + ': callback executed for every object.' );

							}

						} finally {

							renderer.setRenderTarget( previousTarget );
							target.dispose();
							geometry.dispose();

							for ( const material of materials ) material.dispose();

						}

					} );

				}

			}

		} );

	} );

} );
