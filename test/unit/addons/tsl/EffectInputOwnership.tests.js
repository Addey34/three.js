import { Scene, PerspectiveCamera, Texture } from 'three/webgpu';
import { vec4, float, texture, pass, rtt } from 'three/tsl';
import { smaa } from '../../../../examples/jsm/tsl/display/SMAANode.js';
import { fxaa } from '../../../../examples/jsm/tsl/display/FXAANode.js';
import { gaussianBlur } from '../../../../examples/jsm/tsl/display/GaussianBlurNode.js';
import { afterImage } from '../../../../examples/jsm/tsl/display/AfterImageNode.js';
import { rgbShift } from '../../../../examples/jsm/tsl/display/RGBShiftNode.js';
import { sharpen } from '../../../../examples/jsm/tsl/display/SharpenNode.js';
import { sobel } from '../../../../examples/jsm/tsl/display/SobelOperatorNode.js';
import { fsr1 } from '../../../../examples/jsm/tsl/display/FSR1Node.js';
import { lensflare } from '../../../../examples/jsm/tsl/display/LensflareNode.js';
import { dof } from '../../../../examples/jsm/tsl/display/DepthOfFieldNode.js';

import { chromaticAberration } from '../../../../examples/jsm/tsl/display/ChromaticAberrationNode.js';
import { bilateralBlur } from '../../../../examples/jsm/tsl/display/BilateralBlurNode.js';

const effects = { chromaticAberration, bilateralBlur: node => bilateralBlur( node, null, 1, 10 ), smaa, fxaa, gaussianBlur, afterImage, rgbShift, sharpen, sobel, fsr1, lensflare, dof: node => dof( node, float( - 2 ) ) };

export default QUnit.module( 'Addons', () => {

	QUnit.module( 'TSL', () => {

		QUnit.module( 'Effect input ownership', () => {

			for ( const [ name, createEffect ] of Object.entries( effects ) ) {

				QUnit.test( name + ': disposes its implicit RTT, but not its source', assert => {

					const source = vec4( 0.5 );
					const effect = createEffect( source );
					const input = effect.textureNode;
					let targetDisposals = 0;
					let sourceDisposals = 0;

					input.renderTarget.addEventListener( 'dispose', () => targetDisposals ++ );
					source.addEventListener( 'dispose', () => sourceDisposals ++ );

					effect.dispose();

					assert.strictEqual( targetDisposals, 1, 'The helper-owned render target is disposed.' );
					assert.strictEqual( sourceDisposals, 0, 'The source node is not disposed.' );

					if ( targetDisposals === 0 ) input.dispose();
					source.dispose();

				} );

				QUnit.test( name + ': preserves an explicitly shared RTT', assert => {

					const input = rtt( vec4( 0.5 ) );
					const first = createEffect( input );
					const second = createEffect( input );
					let targetDisposals = 0;

					input.renderTarget.addEventListener( 'dispose', () => targetDisposals ++ );

					assert.strictEqual( first.textureNode, input );
					assert.strictEqual( second.textureNode, input );

					first.dispose();
					assert.strictEqual( targetDisposals, 0, 'The first consumer does not own the texture.' );

					second.dispose();
					assert.strictEqual( targetDisposals, 0, 'The second consumer does not own the texture.' );

					input.dispose();
					assert.strictEqual( targetDisposals, 1, 'Only the owner disposes the texture.' );

				} );

				QUnit.test( name + ': preserves pass and texture inputs', assert => {

					const scenePass = pass( new Scene(), new PerspectiveCamera() );
					const map = new Texture();
					const input = texture( map );
					const passEffect = createEffect( scenePass );
					const textureEffect = createEffect( input );
					let passDisposals = 0;
					let textureDisposals = 0;
					let nodeDisposals = 0;

					scenePass.renderTarget.addEventListener( 'dispose', () => passDisposals ++ );
					map.addEventListener( 'dispose', () => textureDisposals ++ );
					input.addEventListener( 'dispose', () => nodeDisposals ++ );

					assert.strictEqual( passEffect.textureNode, scenePass.getTextureNode() );
					assert.strictEqual( textureEffect.textureNode, input );

					passEffect.dispose();
					textureEffect.dispose();

					assert.strictEqual( passDisposals, 0, 'The pass retains its render target.' );
					assert.strictEqual( textureDisposals, 0, 'The caller retains its texture.' );
					assert.strictEqual( nodeDisposals, 0, 'The caller retains its texture node.' );

					scenePass.dispose();
					input.dispose();
					map.dispose();

				} );

			}

		} );

	} );

} );
