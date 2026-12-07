import { MeshBasicNodeMaterial, Mesh, PlaneGeometry, OrthographicCamera, Scene, RenderTarget, Vector4 } from 'three/webgpu';
import { Fn, instancedArray, instanceIndex, storage, uint, uniform } from 'three/tsl';
import { getSharedRenderer } from '../../nodes/tsl/gpu-test-utils.js';

export default QUnit.module( 'Renderers', () => {

	QUnit.module( 'WebGL', () => {

		QUnit.test( 'Compute PBO preserves the first result after storage disposal', async ( assert ) => {

			const renderer = await getSharedRenderer( 'webgl' );

			if ( renderer === null ) {

				assert.ok( true, 'SKIPPED: WebGL is not available.' );
				return;

			}

			const output = instancedArray( 4, 'vec4' );
			const attribute = output.value;
			attribute.array.set( [ 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1 ] );

			const color = uniform( new Vector4( 0, 1, 0, 1 ) );
			const kernel = Fn( () => {

				output.element( instanceIndex ).assign( color );

			} )().compute( 4 );

			const material = new MeshBasicNodeMaterial();
			material.colorNode = storage( attribute, 'vec4' ).toReadOnly().setPBO( true ).element( uint( 1 ) ).rgb;
			material.toneMapped = false;

			const geometry = new PlaneGeometry( 2, 2 );
			const scene = new Scene();
			scene.add( new Mesh( geometry, material ) );
			const camera = new OrthographicCamera( - 1, 1, 1, - 1, 0.1, 10 );
			camera.position.z = 2;
			const target = new RenderTarget( 16, 16, { depthBuffer: false } );
			const previousTarget = renderer.getRenderTarget();

			const render = async () => {

				renderer.setRenderTarget( target );
				renderer.render( scene, camera );
				const pixel = await renderer.readRenderTargetPixelsAsync( target, 8, 8, 1, 1 );
				renderer.setRenderTarget( previousTarget );
				return Array.from( pixel );

			};

			try {

				assert.deepEqual( await render(), [ 255, 0, 0, 255 ], 'Initial CPU data is rendered.' );
				await renderer.computeAsync( kernel );
				assert.deepEqual( await render(), [ 0, 255, 0, 255 ], 'Warm compute data is rendered.' );

				attribute.dispose();
				color.value.set( 0, 0, 1, 1 );
				await renderer.computeAsync( kernel );

				const data = await renderer.getArrayBufferAsync( attribute );
				assert.deepEqual( Array.from( new Float32Array( data ).slice( 4, 8 ) ), [ 0, 0, 1, 1 ], 'Recreated storage holds the computed data.' );
				assert.deepEqual( await render(), [ 0, 0, 255, 255 ], 'First render after storage disposal uses the computed data.' );

			} finally {

				renderer.setRenderTarget( previousTarget );
				kernel.dispose();
				material.dispose();
				geometry.dispose();
				attribute.dispose();
				target.dispose();

			}

		} );

	} );

} );
