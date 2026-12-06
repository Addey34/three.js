import { WebGPURenderer } from 'three/webgpu';
import { Fn, If, Loop, float, uniform, instancedArray, wgsl, glsl, wgslFn, glslFn } from 'three/tsl';

const state = window.ossControl = { ready: false, error: null, results: [], adapters: {}, gpuErrors: [], glErrors: [], lost: [] };
async function run() {
	for ( const backend of [ 'webgpu', 'webgl' ] ) {
		const isGPU = backend === 'webgpu';
		const renderer = new WebGPURenderer( { forceWebGL: ! isGPU, antialias: false } );
		await renderer.init();
		if ( isGPU ? ! renderer.backend.isWebGPUBackend : ! renderer.backend.isWebGLBackend ) throw Error( 'Wrong backend: ' + backend );
		const device = renderer.backend.device;
		const context = renderer.backend.gl;
		if ( isGPU ) {
			state.adapters[ backend ] = Object.fromEntries( [ 'vendor', 'architecture', 'device', 'description', 'isFallbackAdapter' ].map( key => [ key, device.adapterInfo?.[ key ] ?? null ] ) );
			if ( ! state.adapters[ backend ].vendor && ! state.adapters[ backend ].architecture ) throw Error( 'Missing adapter' );
			device.addEventListener( 'uncapturederror', e => state.gpuErrors.push( String( e.error.message ) ) );
			device.lost.then( info => state.lost.push( info.reason ) );
		} else {
			const ext = context.getExtension( 'WEBGL_debug_renderer_info' );
			state.adapters[ backend ] = { version: context.getParameter( context.VERSION ), renderer: context.getParameter( ext ? ext.UNMASKED_RENDERER_WEBGL : context.RENDERER ) };
		}
		const declaration = isGPU ? wgsl( 'var<private> ossCounter : f32;' ) : glsl( 'float ossCounter = 0.0;' );
		const mark = isGPU ? wgslFn( 'fn ossMark(amount: f32) -> void { ossCounter = ossCounter + amount; }', [ declaration ] ) : glslFn( 'void ossMark(float amount) { ossCounter = ossCounter + amount; }', [ declaration ] );
		const read = isGPU ? wgslFn( 'fn ossRead() -> f32 { return ossCounter; }', [ declaration ] ) : glslFn( 'float ossRead() { return ossCounter; }', [ declaration ] );
		const buffer = instancedArray( 1, 'float' );
		const layoutMark = Fn( ( [ amount ] ) => {
			buffer.element( 0 ).addAssign( amount );
		}, 'void' ).setLayout( { name: 'ossLayoutMark', type: 'void', inputs: [ { name: 'amount', type: 'float' } ] } );

		for ( const mode of isGPU ? [ 'native', 'layout' ] : [ 'native' ] ) {
			for ( const enabled of [ true, false ] ) {
				const output = instancedArray( 1, 'float' );
				const canary = instancedArray( 1, 'float' );
				const condition = uniform( enabled ? 1 : 0 );
				const invoke = amount => {
					if ( mode === 'native' ) mark( float( amount ) ).toStack();
					else layoutMark( float( amount ) );
				};
				const kernel = Fn( () => {
					if ( mode === 'layout' ) buffer.element( 0 ).assign( 0 );
					If( condition.greaterThan( 0 ), () => {
						invoke( 2 );
					} ).Else( () => {
						invoke( 5 );
					} );
					Loop( 3, () => {
						invoke( 1 );
					} );
					output.element( 0 ).assign( mode === 'native' ? read() : buffer.element( 0 ) );
					canary.element( 0 ).assign( 91 );
				} )().compute( 1 );
				await renderer.computeAsync( kernel );
				const value = new Float32Array( await renderer.getArrayBufferAsync( output.value ) )[ 0 ];
				const sentinel = new Float32Array( await renderer.getArrayBufferAsync( canary.value ) )[ 0 ];
				if ( isGPU ) await device.queue.onSubmittedWorkDone();
				else {
					const err = context.getError();
					if ( err !== 0 ) state.glErrors.push( err );
				}
				state.results.push( { backend, mode, enabled, value, sentinel, expected: enabled ? 5 : 8 } );
			}
		}
	}
	await new Promise( resolve => setTimeout( resolve, 100 ) );
	state.ready = true;
}
run().catch( error => { state.error = String( error ); state.ready = true; } );
