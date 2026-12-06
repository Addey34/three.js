import { BatchedMesh } from '../../../../src/objects/BatchedMesh.js';
import { BoxGeometry } from '../../../../src/geometries/BoxGeometry.js';
import { MeshBasicMaterial } from '../../../../src/materials/MeshBasicMaterial.js';
import { PerspectiveCamera } from '../../../../src/cameras/PerspectiveCamera.js';

export default QUnit.module( 'Objects', () => {

	QUnit.module( 'BatchedMesh', () => {

		// PUBLIC

		QUnit.test( 'setInstanceCount', ( assert ) => {

			const box = new BoxGeometry( 1, 1, 1 );
			const material = new MeshBasicMaterial( { color: 0x00ff00 } );

			// initialize and add a geometry into the batched mesh
			const batchedMesh = new BatchedMesh( 4, 5000, 10000, material );
			const boxGeometryId = batchedMesh.addGeometry( box );

			// create instances of this geometry
			const boxInstanceIds = [];
			for ( let i = 0; i < 4; i ++ ) {

				boxInstanceIds.push( batchedMesh.addInstance( boxGeometryId ) );

			}

			batchedMesh.deleteInstance( boxInstanceIds[ 2 ] );
			batchedMesh.deleteInstance( boxInstanceIds[ 3 ] );

			// shrink the instance count
			batchedMesh.setInstanceCount( 2 );

			assert.ok( batchedMesh.instanceCount === 2, 'instance count unequal 2' );

		} );

		QUnit.test( 'addInstance reuses the smallest deleted id', ( assert ) => {

			const material = new MeshBasicMaterial();
			const batchedMesh = new BatchedMesh( 8, 1000, 2000, material );
			const geometryId = batchedMesh.addGeometry( new BoxGeometry() );

			for ( let i = 0; i < 8; i ++ ) batchedMesh.addInstance( geometryId );

			const deleted = [ 6, 2, 5, 0, 7, 3 ];
			for ( const id of deleted ) batchedMesh.deleteInstance( id );

			const reused = deleted.map( () => batchedMesh.addInstance( geometryId ) );
			assert.deepEqual( reused, [ 0, 2, 3, 5, 6, 7 ], 'ids are reused in ascending order' );

		} );

		QUnit.test( 'addGeometry reuses the smallest deleted id', ( assert ) => {

			const material = new MeshBasicMaterial();
			const batchedMesh = new BatchedMesh( 1, 5000, 10000, material );

			for ( let i = 0; i < 4; i ++ ) batchedMesh.addGeometry( new BoxGeometry() );

			batchedMesh.deleteGeometry( 2 );
			batchedMesh.deleteGeometry( 1 );

			assert.strictEqual( batchedMesh.addGeometry( new BoxGeometry() ), 1, 'reuses id 1 first' );

		} );

		for ( const indexed of [ true, false ] ) {

			QUnit.test( `optimize coalesces moved vertex ranges (${ indexed ? 'indexed' : 'non-indexed' })`, ( assert ) => {

				const box = new BoxGeometry();
				const geometry = indexed ? box : box.toNonIndexed();
				const material = new MeshBasicMaterial();
				const mesh = new BatchedMesh( 4, 1000, 2000, material );
				const vertexCount = geometry.attributes.position.count;
				const reservedVertexCount = vertexCount + 3;
				const reservedIndexCount = indexed ? geometry.index.count + 3 : - 1;
				const ids = [];

				for ( let i = 0; i < 4; i ++ ) {

					const id = mesh.addGeometry( geometry, reservedVertexCount, reservedIndexCount );
					ids.push( id );
					mesh.addInstance( id );

				}

				const attributes = mesh.geometry.attributes;

				for ( const name in attributes ) attributes[ name ].clearUpdateRanges();
				if ( indexed ) mesh.geometry.index.clearUpdateRanges();

				// A pending replacement must not be changed by optimize().
				mesh.setGeometryAt( ids[ 2 ], geometry );

				const pending = {};
				const expected = {};
				const versions = {};

				for ( const name in attributes ) {

					const attribute = attributes[ name ];
					pending[ name ] = attribute.updateRanges[ 0 ];
					versions[ name ] = attribute.version;

					const start = reservedVertexCount * attribute.itemSize;
					expected[ name ] = attribute.array.slice( start, start * 4 );

				}

				mesh.deleteGeometry( ids[ 0 ] );
				mesh.optimize();

				for ( const name in attributes ) {

					const attribute = attributes[ name ];
					const count = reservedVertexCount * attribute.itemSize;

					assert.strictEqual( attribute.updateRanges[ 0 ], pending[ name ], 'pending range is retained' );
					assert.deepEqual( attribute.updateRanges, [
						{ start: count * 2, count: count },
						{ start: 0, count: count * 3 }
					], name + ' moved ranges are coalesced' );
					assert.deepEqual( attribute.array.slice( 0, count * 3 ), expected[ name ], name + ' compacted data' );
					assert.strictEqual( attribute.version, versions[ name ] + 3, 'version increments preserved' );

				}

				for ( let i = 1; i < ids.length; i ++ ) {

					assert.strictEqual( mesh.getGeometryRangeAt( ids[ i ] ).vertexStart, ( i - 1 ) * reservedVertexCount, 'geometry offset' );

				}

				if ( indexed ) {

					assert.strictEqual( mesh.geometry.index.updateRanges.length, 4, 'index ranges unchanged' );

				}

				// No movement on a second optimize call.
				const ranges = Object.values( attributes ).map( attribute => attribute.updateRanges.map( range => ( { ...range } ) ) );
				mesh.optimize();
				assert.deepEqual( Object.values( attributes ).map( attribute => attribute.updateRanges ), ranges, 'no additional ranges without movement' );

				mesh.dispose();
				material.dispose();
				geometry.dispose();
				if ( geometry !== box ) box.dispose();

			} );

		}

		QUnit.test( 'setGeometrySize', ( assert ) => {

			const material = new MeshBasicMaterial();
			const camera = new PerspectiveCamera();
			camera.updateMatrixWorld();

			const batchedMesh = new BatchedMesh( 4, 1000, 2000, material );
			batchedMesh.perObjectFrustumCulled = false;
			batchedMesh.sortObjects = false;
			batchedMesh.addGeometry( new BoxGeometry() );
			const geometryId = batchedMesh.addGeometry( new BoxGeometry() );
			batchedMesh.addInstance( geometryId );

			batchedMesh.onBeforeRender( {}, null, camera, batchedMesh.geometry, material );

			// growing beyond 65535 vertices switches the index buffer to 32 bit
			batchedMesh.setGeometrySize( 70000, 2000 );
			batchedMesh.onBeforeRender( {}, null, camera, batchedMesh.geometry, material );

			const { start } = batchedMesh.getGeometryRangeAt( geometryId );
			assert.strictEqual( batchedMesh._multiDrawStarts[ 0 ], start * 4, 'draw offsets are updated for the new index type' );

			assert.throws( () => batchedMesh.setGeometrySize( 10, 2000 ), /outside the range 10\./, 'error reports the vertex limit' );

		} );

	} );

} );
