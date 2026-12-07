import { Texture, Vector2 } from 'three/webgpu';
import { texture, vec2 } from 'three/tsl';
import { chromaticAberration } from '../../../../examples/jsm/tsl/display/ChromaticAberrationNode.js';

export default QUnit.module( 'Addons', () => {

	QUnit.module( 'TSL', () => {

		QUnit.module( 'ChromaticAberrationNode', () => {

			QUnit.test( 'Uses the screen center when omitted', assert => {

				const map = new Texture();
				const effect = chromaticAberration( texture( map ) );

				assert.deepEqual( effect.centerNode?.value?.toArray(), [ 0.5, 0.5 ] );

				effect.dispose();
				map.dispose();

			} );

			QUnit.test( 'Uses the screen center when explicitly null', assert => {

				const map = new Texture();
				const effect = chromaticAberration( texture( map ), 1, null );

				assert.deepEqual( effect.centerNode?.value?.toArray(), [ 0.5, 0.5 ] );

				effect.dispose();
				map.dispose();

			} );

			QUnit.test( 'Preserves a supplied center node or vector', assert => {

				const map = new Texture();
				const input = texture( map );
				const center = vec2( 0.25, 0.75 );
				const effect = chromaticAberration( input, 1, center );
				const vectorEffect = chromaticAberration( input, 1, new Vector2( 0.75, 0.25 ) );

				assert.strictEqual( effect.centerNode, center );
				assert.deepEqual( vectorEffect.centerNode.value.toArray(), [ 0.75, 0.25 ] );

				effect.dispose();
				vectorEffect.dispose();
				map.dispose();

			} );

		} );

	} );

} );
