import { InstancedMesh } from '../../../../src/objects/InstancedMesh.js';
import { Mesh } from '../../../../src/objects/Mesh.js';
import { Float32BufferAttribute } from '../../../../src/core/BufferAttribute.js';
import { PlaneGeometry } from '../../../../src/geometries/PlaneGeometry.js';
import { MeshBasicMaterial } from '../../../../src/materials/MeshBasicMaterial.js';
import { Matrix4 } from '../../../../src/math/Matrix4.js';
import { Vector3 } from '../../../../src/math/Vector3.js';
import { Raycaster } from '../../../../src/core/Raycaster.js';

export default QUnit.module( 'Objects', () => {

	QUnit.module( 'InstancedMesh', () => {

		// INHERITANCE
		QUnit.test( 'Extending', ( assert ) => {

			const object = new InstancedMesh();
			assert.strictEqual(
				object instanceof Mesh, true,
				'InstancedMesh extends from Mesh'
			);

		} );

		// INSTANCING
		QUnit.test( 'Instancing', ( assert ) => {

			const object = new InstancedMesh();
			assert.ok( object, 'Can instantiate a InstancedMesh.' );

		} );

		// PUBLIC STUFF
		QUnit.test( 'isInstancedMesh', ( assert ) => {

			const object = new InstancedMesh();
			assert.ok(
				object.isInstancedMesh,
				'InstancedMesh.isInstancedMesh should be true'
			);

		} );

		QUnit.test( 'raycast uses per-instance morph influences', ( assert ) => {

			for ( const relative of [ false, true ] ) {

				const geometry = new PlaneGeometry( 0.5, 0.5 );
				const position = geometry.attributes.position;
				const values = [];

				for ( let i = 0; i < position.count; i ++ ) {

					values.push( relative ? 2 : position.getX( i ) + 2, relative ? 0 : position.getY( i ), relative ? 0 : position.getZ( i ) );

				}

				geometry.morphAttributes.position = [ new Float32BufferAttribute( values, 3 ) ];
				geometry.morphTargetsRelative = relative;

				const material = new MeshBasicMaterial();
				const source = new Mesh( geometry, material );
				const object = new InstancedMesh( geometry, material, 2 );
				const control = new InstancedMesh( geometry, material, 2 );

				try {

					for ( const mesh of [ object, control ] ) {

						mesh.setMatrixAt( 1, new Matrix4().makeTranslation( 5, 0, 0 ) );
						mesh.updateMatrixWorld( true );

					}

					source.morphTargetInfluences[ 0 ] = 0;
					object.setMorphAt( 0, source );
					source.morphTargetInfluences[ 0 ] = 1;
					object.setMorphAt( 1, source );

					const raycaster = new Raycaster( new Vector3(), new Vector3( 0, 0, - 1 ) );
					const intersect = ( mesh, x ) => {

						raycaster.ray.origin.set( x, 0.07, 5 );
						return raycaster.intersectObject( mesh );

					};

					assert.deepEqual( intersect( object, 0 ).map( hit => hit.instanceId ), [ 0 ], 'Unmorphed instance remains selectable.' );
					assert.deepEqual( intersect( object, 5 ), [], 'Original position of the morphed instance is not hit.' );
					assert.deepEqual( intersect( object, 7 ).map( hit => hit.instanceId ), [ 1 ], 'Morphed position is hit.' );
					assert.deepEqual( intersect( control, 5 ).map( hit => hit.instanceId ), [ 1 ], 'A mesh without morph weights does not inherit them.' );
					assert.deepEqual( intersect( control, 7 ), [], 'Unmorphed control does not hit the deformed position.' );

				} finally {

					object.dispose();
					control.dispose();
					geometry.dispose();
					material.dispose();

				}

			}

		} );

		QUnit.test( 'dispose', ( assert ) => {

			assert.expect( 0 );

			const object = new InstancedMesh();
			object.dispose();

		} );

	} );

} );
