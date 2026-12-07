import { Fn, float, instanceIndex, instancedArray, vec4 } from 'three/tsl';
import { ReadbackBuffer } from 'three/webgpu';
import { getSharedRenderer } from '../../nodes/tsl/gpu-test-utils.js';

export default QUnit.module( 'Renderers', () => {

	QUnit.module( 'WebGL', () => {

		QUnit.module( 'ReadbackBuffer', () => {

			QUnit.test( 'ReadbackBuffer requires release before reuse', async ( assert ) => {

				const renderer = await getSharedRenderer( 'webgl' );

				if ( renderer === null ) {

					assert.ok( true, 'SKIPPED: WebGL is not available.' );
					return;

				}

				const output = instancedArray( 4, 'vec4' );
				const kernel = Fn( () => {

					output.element( instanceIndex ).assign( vec4( float( instanceIndex ).add( 10 ) ) );

				} )().compute( 4 );

				const target = new ReadbackBuffer( 64 );

				try {

					await renderer.computeAsync( kernel );
					await renderer.getArrayBufferAsync( output.value, target, 0, 16 );
					const first = target.buffer;
					assert.deepEqual( Array.from( new Float32Array( first ) ), [ 10, 10, 10, 10 ], 'Initial readback is correct.' );

					let rejection = null;

					try {

						await renderer.getArrayBufferAsync( output.value, target, 16, 16 );

					} catch ( error ) {

						rejection = error;

					}

					assert.ok( rejection !== null && /must be released/i.test( rejection.message ) && target.buffer === first, 'Held readback must reject reuse and preserve its buffer.' );

					target.release();
					await renderer.getArrayBufferAsync( output.value, target, 16, 16 );
					assert.deepEqual( Array.from( new Float32Array( target.buffer ) ), [ 11, 11, 11, 11 ], 'Readback is reusable after release.' );

				} finally {

					target.dispose();
					kernel.dispose();
					output.value.dispose();

				}

			} );

		} );

	} );

} );
