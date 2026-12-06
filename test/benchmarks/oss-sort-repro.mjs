import * as THREE from '../../build/three.webgpu.js';

function baselineSort( a, b ) {

	if ( a.groupOrder !== b.groupOrder ) {

		return a.groupOrder - b.groupOrder;

	} else if ( a.renderOrder !== b.renderOrder ) {

		return a.renderOrder - b.renderOrder;

	} else if ( a.z !== b.z ) {

		return a.z - b.z;

	} else {

		return a.id - b.id;

	}

}

function candidateSort( a, b ) {

	if ( a.groupOrder !== b.groupOrder ) {

		return a.groupOrder - b.groupOrder;

	} else if ( a.renderOrder !== b.renderOrder ) {

		return a.renderOrder - b.renderOrder;

	} else if ( a.z !== b.z ) {

		return a.z < b.z ? - 1 : a.z > b.z ? 1 : a.z - b.z;

	} else {

		return a.id - b.id;

	}

}

const params = new URLSearchParams( location.search );
const mode = params.get( 'mode' ) || 'baseline';
const count = Number( params.get( 'objects' ) || 1000 );
const dynamic = params.get( 'motion' ) !== 'static';
const verifyOrder = params.get( 'verifyOrder' ) === '1';
const status = document.querySelector( '#status' );
const state = window.ossSortRepro = { mode, count, dynamic, revision: THREE.REVISION, ready: false, frames: 0, error: null };

function fail( error ) {
	state.error = String( error );
	status.textContent = 'FAILED: ' + state.error;
	console.error( error );
}

async function start() {
	if ( ! [ 'baseline', 'candidate' ].includes( mode ) ) throw Error( 'Invalid mode' );
	if ( ! Number.isInteger( count ) || count < 1 || count > 10000 ) throw Error( 'Invalid object count' );
	const renderer = new THREE.WebGPURenderer( { antialias: false, powerPreference: 'high-performance' } );
	renderer.setPixelRatio( 1 );
	renderer.setSize( 320, 180 );
	document.body.appendChild( renderer.domElement );
	await renderer.init();
	if ( ! renderer.backend.isWebGPUBackend ) throw Error( 'WebGPU unavailable; fallback rejected' );
	state.backend = 'WebGPU';
	const adapterInfo = renderer.backend.device.adapterInfo;
	if ( ! adapterInfo ) throw Error( 'Actual device adapter identity unavailable' );
	state.adapter = Object.fromEntries( [ 'vendor', 'architecture', 'device', 'description', 'isFallbackAdapter' ].map( key => [ key, adapterInfo[ key ] ?? null ] ) );
	if ( ! state.adapter.vendor && ! state.adapter.architecture && ! state.adapter.description ) throw Error( 'Empty adapter identity' );
	renderer.backend.device.lost.then( info => fail( 'Device lost: ' + info.reason ) );
	renderer.backend.device.addEventListener( 'uncapturederror', event => fail( event.error ) );
	renderer.setOpaqueSort( mode === 'baseline' ? baselineSort : candidateSort );
	renderer.info.autoReset = false;

	const scene = new THREE.Scene();
	const meshIndices = new WeakMap();
	let capturedOrder = null;
	if ( verifyOrder ) {
		state.orders = {};
		renderer.setRenderObjectFunction( ( ...args ) => {
			if ( capturedOrder !== null ) {
				const index = meshIndices.get( args[ 0 ] );
				if ( index !== undefined ) capturedOrder.push( index );
			}
			renderer.renderObject( ...args );
		} );
	}
	const camera = new THREE.PerspectiveCamera( 50, 320 / 180, 0.1, 200 );
	const geometry = new THREE.BoxGeometry( 0.65, 0.65, 0.65 );
	const material = new THREE.MeshBasicMaterial( { color: 0x4488cc } );
	let seed = 123456789;
	const random = () => { seed = ( Math.imul( seed, 1664525 ) + 1013904223 ) >>> 0; return seed / 4294967296; };
	for ( let i = 0; i < count; i ++ ) {
		const mesh = new THREE.Mesh( geometry, material );
		mesh.position.set( ( random() - 0.5 ) * 24, ( random() - 0.5 ) * 24, ( random() - 0.5 ) * 24 );
		mesh.frustumCulled = false;
		if ( verifyOrder ) meshIndices.set( mesh, i );
		scene.add( mesh );
	}

	function frame() {
		try {
			if ( state.error ) return;
			const angle = dynamic ? state.frames * 0.009 : 0.5;
			camera.position.set( Math.sin( angle ) * 48, 10, Math.cos( angle ) * 48 );
			camera.lookAt( 0, 0, 0 );
			renderer.info.reset();
			const capture = verifyOrder && [ 119, 120, 149 ].includes( state.frames );
			if ( capture ) capturedOrder = [];
			renderer.render( scene, camera );
			if ( capture ) {
				if ( capturedOrder.length !== count || new Set( capturedOrder ).size !== count ) throw Error( 'Invalid mesh draw order at frame ' + state.frames );
				state.orders[ state.frames ] = capturedOrder;
				capturedOrder = null;
			}
			state.frames ++;
			if ( state.frames === 120 ) {
				state.drawCalls = renderer.info.render.drawCalls;
				state.triangles = renderer.info.render.triangles;
				if ( state.drawCalls < count || state.triangles < count * 12 ) throw Error( 'Unexpected workload' );
				state.ready = true;
				status.textContent = 'READY — ' + mode + ' — ' + count + ' objects — ' + state.drawCalls + ' draws';
			}
			requestAnimationFrame( frame );
		} catch ( error ) { fail( error ); }
	}
	requestAnimationFrame( frame );
}

start().catch( fail );
