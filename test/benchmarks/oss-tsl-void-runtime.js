import { Fn, instancedArray, instanceIndex, wgsl, glsl, wgslFn, glslFn } from 'three/tsl';
import { getSharedRenderer } from '../unit/src/nodes/tsl/gpu-test-utils.js';
import '../unit/src/nodes/tsl/TSLFnLayout.tests.js';

const state = window.ossVoidRuntime = { ready: false, error: null, tests: [], adapters: {}, native: [] };
let current;
QUnit.testStart( data => {
	current = { name: data.name, module: data.module, assertions: [] };
} );
QUnit.log( data => {
	current.assertions.push( { result: data.result, message: data.message, actual: data.actual, expected: data.expected } );
} );
QUnit.testDone( data => {
	state.tests.push( { ...current, failed: data.failed, passed: data.passed, total: data.total } );
} );
QUnit.done( data => {
	state.stats = data;
	state.ready = true;
} );

const gpuErrors = [];
const glErrors = [];
const lost = [];
async function init() {
	const gpu = await getSharedRenderer( 'webgpu' );
	if ( ! gpu?.backend.isWebGPUBackend ) throw Error( 'Actual WebGPU required; no soft skip' );
	const device = gpu.backend.device;
	state.adapters.webgpu = Object.fromEntries( [ 'vendor', 'architecture', 'device', 'description', 'isFallbackAdapter' ].map( key => [ key, device.adapterInfo?.[ key ] ?? null ] ) );
	if ( ! state.adapters.webgpu.vendor && ! state.adapters.webgpu.architecture ) throw Error( 'Missing WebGPU adapter' );
	device.addEventListener( 'uncapturederror', e => gpuErrors.push( String( e.error.message ) ) );
	device.lost.then( info => lost.push( info.reason ) );

	for ( const backend of [ 'webgpu', 'webgl' ] ) {
		const renderer = backend === 'webgpu' ? gpu : await getSharedRenderer( backend );
		if ( ! renderer || ( backend === 'webgl' && ! renderer.backend.isWebGLBackend ) ) {
			state.adapters[ backend ] = { unavailable: true };
			continue;
		}
		if ( backend === 'webgl' ) {
			const context = renderer.backend.gl;
			const ext = context.getExtension( 'WEBGL_debug_renderer_info' );
			state.adapters.webgl = { version: context.getParameter( context.VERSION ), renderer: context.getParameter( ext ? ext.UNMASKED_RENDERER_WEBGL : context.RENDERER ) };
		}
		QUnit.test( 'Native void side effects [' + backend + ']', async assert => {
			const isGPU = backend === 'webgpu';
			const declaration = isGPU ? wgsl( 'var<private> ossCounter : f32;' ) : glsl( 'float ossCounter = 0.0;' );
			const mark = isGPU ? wgslFn( 'fn ossMark() -> void { ossCounter = ossCounter + 2.0; }', [ declaration ] ) : glslFn( 'void ossMark() { ossCounter = ossCounter + 2.0; }', [ declaration ] );
			const read = isGPU ? wgslFn( 'fn ossRead() -> f32 { return ossCounter; }', [ declaration ] ) : glslFn( 'float ossRead() { return ossCounter; }', [ declaration ] );
			const output = instancedArray( 1, 'float' );
			const canary = instancedArray( 1, 'float' );
			const kernel = Fn( () => {
				mark().toStack();
				mark().toStack();
				output.element( instanceIndex ).assign( read() );
				canary.element( instanceIndex ).assign( 91 );
			} )().compute( 1 );
			await renderer.computeAsync( kernel );
			const value = new Float32Array( await renderer.getArrayBufferAsync( output.value ) )[ 0 ];
			const sentinel = new Float32Array( await renderer.getArrayBufferAsync( canary.value ) )[ 0 ];
			if ( isGPU ) await device.queue.onSubmittedWorkDone();
			else {
				const error = renderer.backend.gl.getError();
				if ( error !== 0 ) glErrors.push( error );
			}
			state.native.push( { backend, value, sentinel } );
			assert.strictEqual( sentinel, 91, 'dispatch canary' );
			assert.strictEqual( value, 4, 'two native calls executed' );
		} );
	}
	state.gpuErrors = gpuErrors;
	state.glErrors = glErrors;
	state.lost = lost;
	QUnit.start();
}
init().catch( error => { state.error = String( error ); state.ready = true; } );
