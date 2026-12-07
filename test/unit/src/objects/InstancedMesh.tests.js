import { InstancedMesh } from '../../../../src/objects/InstancedMesh.js';
import { Mesh } from '../../../../src/objects/Mesh.js';
import { Float32BufferAttribute } from '../../../../src/core/BufferAttribute.js';
import { PlaneGeometry } from '../../../../src/geometries/PlaneGeometry.js';
import { MeshBasicMaterial } from '../../../../src/materials/MeshBasicMaterial.js';
import { Matrix4 } from '../../../../src/math/Matrix4.js';
import { Vector3 } from '../../../../src/math/Vector3.js';
import { Raycaster } from '../../../../src/core/Raycaster.js';
import { BufferGeometry } from '../../../../src/core/BufferGeometry.js';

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

		QUnit.test( 'setMorphAt preserves instance capacity', ( assert ) => {

			const geometry = new BufferGeometry();
			geometry.setAttribute( 'position', new Float32BufferAttribute( [ 0, 0, 0 ], 3 ) );
			geometry.morphAttributes.position = [ new Float32BufferAttribute( [ 1, 0, 0 ], 3 ) ];
			const material = new MeshBasicMaterial();
			const source = new Mesh( geometry, material );

			try {

				for ( const relative of [ false, true ] ) {

					geometry.morphTargetsRelative = relative;
					const object = new InstancedMesh( geometry, material, 4 );

					try {

						object.count = 2;
						source.morphTargetInfluences[ 0 ] = 0.25;
						object.setMorphAt( 0, source );

						assert.strictEqual( object.morphTexture.image.height, 4, 'Morph texture uses allocated instance capacity.' );

						// Avoid masking the capacity assertion with an out-of-range exception.
						if ( object.morphTexture.image.height !== 4 ) continue;

						object.count = 0;
						source.morphTargetInfluences[ 0 ] = 0.75;
						object.setMorphAt( 3, source );
						object.count = 4;
						object.getMorphAt( 3, source );
						assert.strictEqual( source.morphTargetInfluences[ 0 ], 0.75, 'Inactive instance retains its morph weight.' );
						object.getMorphAt( 0, source );
						assert.strictEqual( source.morphTargetInfluences[ 0 ], 0.25, 'Existing instance retains its morph weight.' );
						assert.deepEqual( Array.from( object.morphTexture.image.data.slice( 6, 8 ) ), [ relative ? 1 : 0.25, 0.75 ], 'Base and morph influence are stored correctly.' );

					} finally {

						object.dispose();

					}

				}

			} finally {

				geometry.dispose();
				material.dispose();

			}

		} );

		QUnit.test( 'dispose', ( assert ) => {

			assert.expect( 0 );

			const object = new InstancedMesh();
			object.dispose();

		} );

	} );

} );
