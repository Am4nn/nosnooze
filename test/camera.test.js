import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickCamera, videoConstraints } from '../public/js/logic/camera.js';

const cam = (label, deviceId = label) => ({ kind: 'videoinput', label, deviceId });
const mic = { kind: 'audioinput', label: 'Microphone (Realtek)', deviceId: 'mic' };
const builtIn = cam('Integrated Camera');
const usb = cam('USB2.0 HD UVC WebCam (13d3:56dd)');
const logitech = cam('Logitech C270 (046d:0825)');

test('the camera named in settings wins, ignoring case', () => {
  assert.equal(pickCamera([builtIn, logitech, usb], 'c270'), logitech);
});

test('a missing named camera falls back to an external one, then to any camera', () => {
  assert.equal(pickCamera([mic, builtIn, usb], 'C270'), usb);
  assert.equal(pickCamera([mic, builtIn], 'C270'), builtIn);
  assert.equal(pickCamera([builtIn, usb], ''), usb);
});

test('every window opens the chosen camera at its full sensor, never resized or cropped', () => {
  assert.deepEqual(videoConstraints(logitech), { deviceId: { exact: logitech.deviceId }, width: { ideal: 1280 }, height: { ideal: 960 }, frameRate: { ideal: 30 }, resizeMode: 'none' });
});

test('no camera at all gives nothing', () => {
  assert.equal(pickCamera([mic], 'C270'), null);
  assert.equal(pickCamera([], ''), null);
});
