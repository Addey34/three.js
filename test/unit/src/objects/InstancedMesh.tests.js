import { InstancedMesh } from '../../../../src/objects/InstancedMesh.js';
import { Mesh } from '../../../../src/objects/Mesh.js';
import { BufferGeometry } from '../../../../src/core/BufferGeometry.js';
import { Float32BufferAttribute } from '../../../../src/core/BufferAttribute.js';
import { MeshBasicMaterial } from '../../../../src/materials/MeshBasicMaterial.js';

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
