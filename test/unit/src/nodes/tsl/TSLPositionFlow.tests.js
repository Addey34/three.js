import { Mesh, MeshNormalNodeMaterial, OrthographicCamera, PlaneGeometry, RenderTarget, Scene } from 'three/webgpu';
import { Fn, normalLocal, positionLocal, property, uniform, vec3 } from 'three/tsl';
import { getSharedRenderer } from './gpu-test-utils.js';

export default QUnit.module( 'Nodes', () => {

	QUnit.module( 'TSL', () => {

		QUnit.module( 'Position flow', () => {

			for ( const backend of [ 'webgpu', 'webgl' ] ) {

				QUnit.test( 'preserves normal dependencies (' + backend + ')', async ( assert ) => {

					const renderer = await getSharedRenderer( backend );

					if ( renderer === null || ( backend === 'webgpu' ? renderer.backend.isWebGPUBackend !== true : renderer.backend.isWebGLBackend !== true ) ) {

						assert.ok( true, 'SKIPPED: requested backend is not available.' );
						return;

					}

					const target = new RenderTarget( 16, 16, { depthBuffer: false } );
					const camera = new OrthographicCamera( - 1, 1, 1, - 1, 0.1, 10 );
					camera.position.z = 2;

					const geometry = new PlaneGeometry();
					const previousTarget = renderer.getRenderTarget();
					const previousCallback = renderer.debug.onNodeBuilderCreated;
					const materials = [];

					try {

						renderer.setRenderTarget( target );

						for ( const control of [ true, false ] ) {

							const scale = property( 'float', 'positionFlowScale' );
							const unused = property( 'float', 'positionFlowUnused' );

							const transform = Fn( () => {

								scale.assign( uniform( 0.5 ) );
								unused.assign( 0.125 );

								if ( control ) positionLocal.mulAssign( scale );

								normalLocal.mulAssign( scale );
								normalLocal.addAssign( vec3( 0.5, 0, 0 ) );

							}, 'void' );

							class TestMaterial extends MeshNormalNodeMaterial {

								customProgramCacheKey() {

									return super.customProgramCacheKey() + ':positionFlow:' + control;

								}

								setupPosition( builder ) {

									const result = super.setupPosition( builder );
									transform();
									return result;

								}

							}

							const material = new TestMaterial( { toneMapped: false } );
							materials.push( material );

							const mesh = new Mesh( geometry, material );
							mesh.frustumCulled = false;

							const scene = new Scene();
							scene.add( mesh );

							let shader = '';

							renderer.debug.onNodeBuilderCreated = builder => {

								if ( builder.object !== mesh ) return;

								const build = builder.build;

								builder.build = function ( ...args ) {

									const result = build.apply( this, args );
									shader = this.vertexShader;
									return result;

								};

							};

							renderer.render( scene, camera );

							const pixels = await renderer.readRenderTargetPixelsAsync( target, 8, 8, 1, 1 );
							const expected = [ 178, 55, 178, 255 ];
							const label = control ? 'Position and normal' : 'Normal only';

							assert.ok( shader.length > 0, label + ': vertex shader captured.' );
							assert.ok( /\bpositionFlowScale\s*=/.test( shader ), label + ': required assignment is retained.' );
							assert.notOk( /\bpositionFlowUnused\s*=/.test( shader ), label + ': unused assignment is removed.' );
							assert.ok( pixels.length === 4 && expected.every( ( value, i ) => Math.abs( pixels[ i ] - value ) <= 2 ), label + ': correct normal color (' + Array.from( pixels ).join( ', ' ) + ').' );

						}

					} finally {

						renderer.debug.onNodeBuilderCreated = previousCallback;
						renderer.setRenderTarget( previousTarget );
						target.dispose();
						geometry.dispose();

						for ( const material of materials ) material.dispose();

					}

				} );

			}

		} );

	} );

} );
