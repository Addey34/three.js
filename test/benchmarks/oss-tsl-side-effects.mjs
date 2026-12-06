import { WebGPURenderer, REVISION } from 'three/webgpu';
import { Fn, float, instancedArray } from 'three/tsl';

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
	reported: null
};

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
		let expression = tests[ mode ];
		if ( mode === 'reported' ) {
			// Match the reporter: declarations outside the compute function,
			// function invocation and read inside it.
			const value = float( 0 ).toVar( 'value' );
			const setValue = Fn( () => {
				value.assign( 4 );
				return float( 0 );
			} ).setLayout( { name: 'setValue', type: 'float', inputs: [] } );
			expression = () => setValue().add( value );
		}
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
	state.cases.push( { name: mode, expected: [ 4 ], actual: result, gpuErrors, shaders } );
	state.ready = true;
	document.querySelector( '#result' ).textContent = JSON.stringify( state, null, 2 );
}

run().catch( error => {
	state.error = String( error );
	state.ready = true;
	document.querySelector( '#result' ).textContent = JSON.stringify( state, null, 2 );
} );
