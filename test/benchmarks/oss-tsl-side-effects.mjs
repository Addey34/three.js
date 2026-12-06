import { WebGPURenderer, REVISION } from 'three/webgpu';
import { Fn, float, instancedArray, property } from 'three/tsl';

const state = window.ossTSL = { ready: false, error: null, revision: REVISION, cases: [] };
const mode = new URLSearchParams( location.search ).get( 'case' );
const tests = {
	constant: () => float( 4 ),
	local: () => {
		const value = float( 0 ).toVar();
		value.assign( 4 );
		return value;
	},
	pureLayout: () => Fn( () => float( 4 ) ).setLayout( { name: 'pureValue', type: 'float', inputs: [] } )(),
	localLayout: () => Fn( () => {
		const value = float( 0 ).toVar();
		value.assign( 4 );
		return value;
	} ).setLayout( { name: 'localValue', type: 'float', inputs: [] } )(),
	inlineCapture: () => {
		const value = float( 0 ).toVar( 'value' );
		const setValue = Fn( () => {
			value.assign( 4 );
			return float( 0 );
		} );
		return setValue().add( value );
	},
	reported: null,
	returnValue: null,
	localRepeated: null,
	sharedRead: null,
	propertyWrite: null,
	propertyRead: null,
	sharedVoid: null,
	nestedLayout: null,
	sharedRepeated: null,
	explicitVoid: null,
	inlineVoid: null,
	parameterReturn: null,
	storageWrite: null,
	storageRead: null,
	storageVoid: null,
	storageVoidTwice: null,
	storageVoidNested: null,
	storageVoidInline: null,
	storageVoidLayoutOnly: null
};

const expected = { localRepeated: 8, sharedRepeated: 12, storageVoidTwice: 4 };

function createExpression( name ) {
	if ( tests[ name ] !== null ) return tests[ name ];

	const layout = ( fn, name, type = 'float' ) => Fn( fn ).setLayout( { name, type, inputs: [] } );

	if ( name === 'parameterReturn' ) {
		const increment = Fn( ( [ x ] ) => x.add( 1 ) ).setLayout( {
			name: 'incrementParameter', type: 'float', inputs: [ { name: 'x', type: 'float' } ]
		} );
		return () => {
			const value = float( 2 ).toVar();
			value.assign( increment( value ) );
			value.assign( increment( value ) );
			return value;
		};
	}

	if ( name.startsWith( 'storage' ) ) {
		const buffer = instancedArray( 1, 'float' );
		if ( name === 'storageRead' ) {
			const read = layout( () => buffer.element( 0 ), 'readStorage' );
			return () => {
				buffer.element( 0 ).assign( 4 );
				return read();
			};
		}
		if ( name === 'storageVoidTwice' || name === 'storageVoidNested' || name === 'storageVoidInline' || name === 'storageVoidLayoutOnly' ) {
			const increment = name === 'storageVoidLayoutOnly' ? Fn( () => {
				buffer.element( 0 ).addAssign( 2 );
			} ) : Fn( () => {
				buffer.element( 0 ).addAssign( 2 );
			}, 'void' );
			if ( name !== 'storageVoidInline' ) increment.setLayout( { name: 'incrementStorage', type: 'void', inputs: [] } );
			const outer = Fn( () => {
				increment();
				increment();
			}, 'void' ).setLayout( { name: 'outerStorage', type: 'void', inputs: [] } );
			return () => {
				buffer.element( 0 ).assign( 0 );
				if ( name === 'storageVoidNested' ) {
					outer();
				} else {
					increment();
					increment();
				}
				return buffer.element( 0 );
			};
		}
		if ( name === 'storageVoid' ) {
			const write = Fn( () => {
				buffer.element( 0 ).assign( 4 );
			}, 'void' ).setLayout( { name: 'writeStorageVoid', type: 'void', inputs: [] } );
			return () => {
				buffer.element( 0 ).assign( 0 );
				write();
				return buffer.element( 0 );
			};
		}
		const write = layout( () => {
			buffer.element( 0 ).assign( 4 );
			return float( 0 );
		}, 'writeStorage' );
		return () => {
			buffer.element( 0 ).assign( 0 );
			const token = write().toVar();
			return token.add( buffer.element( 0 ) );
		};
	}

	if ( name === 'returnValue' ) {
		const getValue = layout( () => float( 4 ), 'getValue' );
		return () => {
			const value = float( 0 ).toVar();
			value.assign( getValue() );
			return value;
		};
	}

	if ( name === 'localRepeated' ) {
		const local = layout( () => {
			const value = float( 3 ).toVar();
			value.addAssign( 1 );
			return value;
		}, 'localRepeated' );
		return () => local().add( local() );
	}

	const value = name.startsWith( 'property' ) ? property( 'float', 'value' ) : float( 0 ).toVar( 'value' );

	if ( name === 'sharedRead' || name === 'propertyRead' ) {
		const getValue = layout( () => value, 'getValue' );
		return () => {
			value.assign( 4 );
			return getValue();
		};
	}

	if ( name === 'explicitVoid' || name === 'inlineVoid' ) {
		const write = Fn( () => {
			value.assign( 4 );
		}, 'void' );
		if ( name === 'explicitVoid' ) write.setLayout( { name: 'writeExplicitVoid', type: 'void', inputs: [] } );
		return () => {
			value.assign( 0 );
			write();
			return value;
		};
	}

	if ( name === 'sharedVoid' ) {
		const setValue = layout( () => {
			value.assign( 4 );
		}, 'setValue', 'void' );
		return () => {
			setValue();
			return value;
		};
	}

	if ( name === 'sharedRepeated' ) {
		const increment = layout( () => {
			value.addAssign( 1 );
			return value;
		}, 'increment' );
		return () => {
			value.assign( 0 );
			const first = increment().toVar();
			const second = increment().toVar();
			return first.mul( 10 ).add( second );
		};
	}

	const setValue = layout( () => {
		value.assign( 4 );
		return float( 0 );
	}, 'setValue' );

	if ( name === 'nestedLayout' ) {
		const outer = layout( () => setValue(), 'outer' );
		return () => outer().add( value );
	}

	if ( name === 'propertyWrite' ) {
		return () => {
			value.assign( 0 );
			return setValue().add( value );
		};
	}

	if ( name === 'reported' ) return () => setValue().add( value );

	throw Error( 'Unhandled case: ' + name );
}

async function run() {
	if ( ! Object.hasOwn( tests, mode ) ) throw Error( 'Unknown case' );
	const renderer = new WebGPURenderer();
	await renderer.init();
	if ( ! renderer.backend.isWebGPUBackend ) throw Error( 'WebGPU backend required' );
	const device = renderer.backend.device;
	state.adapter = Object.fromEntries( [ 'vendor', 'architecture', 'device', 'description', 'isFallbackAdapter' ].map( key => [ key, device.adapterInfo?.[ key ] ?? null ] ) );
	if ( ! state.adapter.vendor && ! state.adapter.architecture ) throw Error( 'Missing adapter identity' );
	const gpuErrors = [];
	device.addEventListener( 'uncapturederror', e => gpuErrors.push( String( e.error.message ) ) );
	device.lost.then( info => { state.error = 'Device lost: ' + info.reason; } );
	const shaders = [];
	const createShaderModule = device.createShaderModule.bind( device );
	device.createShaderModule = descriptor => {
		shaders.push( { label: descriptor.label ?? null, code: descriptor.code } );
		return createShaderModule( descriptor );
	};
	let result;
	try {
		const output = instancedArray( 1, 'float' );
		const expression = createExpression( mode );
		const compute = Fn( () => {
			output.element( 0 ).assign( expression() );
		} )().compute( 1 );
		await renderer.computeAsync( compute );
		await device.queue.onSubmittedWorkDone();
		result = Array.from( new Float32Array( await renderer.getArrayBufferAsync( output.value ) ) );
		await device.queue.onSubmittedWorkDone();
	} finally {
		device.createShaderModule = createShaderModule;
	}
	await new Promise( resolve => setTimeout( resolve, 50 ) );
	state.cases.push( { name: mode, expected: [ expected[ mode ] ?? 4 ], actual: result, gpuErrors, shaders } );
	state.ready = true;
	document.querySelector( '#result' ).textContent = JSON.stringify( state, null, 2 );
}

run().catch( error => {
	state.error = String( error );
	state.ready = true;
	document.querySelector( '#result' ).textContent = JSON.stringify( state, null, 2 );
} );
