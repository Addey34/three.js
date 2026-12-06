import RenderList from '../../../../../src/renderers/common/RenderList.js';

export default QUnit.module( 'Renderers', () => {

	QUnit.module( 'Common', () => {

		QUnit.module( 'RenderList', () => {

			QUnit.test( 'sort opaque items', ( assert ) => {

				const lighting = { getNode: () => ( {} ) };
				const camera = { reversedDepth: false };
				const list = new RenderList( lighting, {}, camera );
				const material = { transparent: false };
				const items = [
					{ id: 5, group: 0, order: 0, z: 0.25 },
					{ id: 3, group: 0, order: 0, z: 0.25 },
					{ id: 2, group: 0, order: 0, z: - 0.5 },
					{ id: 1, group: 0, order: 1, z: - 0.75 },
					{ id: 4, group: 1, order: 0, z: - 1 }
				];

				for ( const reversedDepth of [ false, true ] ) {

					camera.reversedDepth = reversedDepth;
					list.begin();

					for ( const item of items ) {

						list.push( { id: item.id, renderOrder: item.order }, {}, material, item.group, item.z, null, null );

					}

					list.sort();

					assert.deepEqual( list.opaque.map( item => item.id ), reversedDepth ? [ 3, 5, 2, 1, 4 ] : [ 2, 3, 5, 1, 4 ], 'group, render order, depth and ID priorities' );

					list.sort( ( a, b ) => b.id - a.id );

					assert.deepEqual( list.opaque.map( item => item.id ), [ 5, 4, 3, 2, 1 ], 'custom comparator' );

				}

			} );

			QUnit.test( 'sort opaque depth edge cases', ( assert ) => {

				const lighting = { getNode: () => ( {} ) };
				const list = new RenderList( lighting, {}, { reversedDepth: false } );
				const material = { transparent: false };
				const depths = [ Infinity, 0, - 0, - Infinity, Number.MIN_VALUE, - Number.MIN_VALUE ];

				for ( let i = 0; i < depths.length; i ++ ) {

					list.push( { id: i, renderOrder: 0 }, {}, material, 0, depths[ i ], null, null );

				}

				list.sort();

				assert.deepEqual( list.opaque.map( item => item.id ), [ 3, 5, 1, 2, 4, 0 ], 'infinite, subnormal and equal depths' );

				for ( const depths of [ [ NaN, 0 ], [ 0, NaN ] ] ) {

					list.begin();
					list.push( { id: 2, renderOrder: 0 }, {}, material, 0, depths[ 0 ], null, null );
					list.push( { id: 1, renderOrder: 0 }, {}, material, 0, depths[ 1 ], null, null );
					list.sort();

					assert.deepEqual( list.opaque.map( item => item.id ), [ 2, 1 ], 'unordered depth preserves insertion order for two items' );

				}

			} );

		} );

	} );

} );
