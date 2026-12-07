import { Fn, float, instanceIndex, instancedArray, vec4 } from 'three/tsl';
import { getSharedRenderer } from '../../nodes/tsl/gpu-test-utils.js';

export default QUnit.module( 'Renderers', () => {

	QUnit.module( 'WebGL', () => {

		QUnit.module( 'ReadbackBuffer', () => {

			QUnit.test( 'Readback preserves bytes beyond requested count', async ( assert ) => {

				const renderer = await getSharedRenderer( 'webgl' );

				if ( renderer === null ) {

					assert.ok( true, 'SKIPPED: WebGL is not available.' );
					return;

				}

				const output = instancedArray( 4, 'vec4' );
				const kernel = Fn( () => {

					output.element( instanceIndex ).assign( vec4( float( instanceIndex ).add( 10 ) ) );

				} )().compute( 4 );

				try {

					await renderer.computeAsync( kernel );
					const target = new ArrayBuffer( 32 );
					new Float32Array( target ).fill( - 99 );

					const result = await renderer.getArrayBufferAsync( output.value, target, 16, 16 );
					assert.strictEqual( result, target, 'Caller-owned buffer is returned.' );
					assert.deepEqual( Array.from( new Float32Array( target ) ), [ 11, 11, 11, 11, - 99, - 99, - 99, - 99 ], 'Only the requested bytes are overwritten.' );

				} finally {

					kernel.dispose();
					output.value.dispose();

				}

			} );

		} );

	} );

} );
