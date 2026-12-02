// Windows labels USB cameras with "USB" or a vendor:product id; a built-in one says so.
const EXTERNAL = /usb|\([0-9a-f]{4}:[0-9a-f]{4}\)/i;
const BUILT_IN = /integrated|built-?in|internal/i;

// The alarm, Test tonight and Camera setup all choose and open the camera this one way, so what is checked at night is
// what the morning gets. A camera that is not the one named in settings still beats the typing fallback.
export function pickCamera(devices, match) {
  const cameras = devices.filter((d) => d.kind === 'videoinput');
  const wanted = match.trim().toLowerCase();
  return (
    (wanted && cameras.find((d) => d.label.toLowerCase().includes(wanted))) ||
    cameras.find((d) => EXTERNAL.test(d.label) && !BUILT_IN.test(d.label)) ||
    cameras[0] ||
    null
  );
}

// A 4:3 camera gives its whole sensor at 1280×960 and a 16:9 one its 1280×720; with no resizing Chrome never crops one
// shape into the other, and framing uses whatever arrives.
export const videoConstraints = (device) => ({ deviceId: { exact: device.deviceId }, width: { ideal: 1280 }, height: { ideal: 960 }, frameRate: { ideal: 30 }, resizeMode: 'none' });
