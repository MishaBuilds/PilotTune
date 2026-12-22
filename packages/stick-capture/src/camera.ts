/**
 * Camera-frame roll/yaw transform per docs/04-ALGORITHMS-AND-TESTPACK.md §4.7
 * and ADR-003.
 *
 * [VERIFY] V-7: derived from first principles (FRD body frame, positive
 * camera uptilt), NOT yet validated against simulation or signed real logs.
 * Never present these outputs as verified; if the sign convention is wrong,
 * the fix is a documented adapter change with updated tests, never a hidden
 * sign switch.
 */

/** Traceability id for the unverified camera sign convention. */
export const CAMERA_TRANSFORM_VERIFY_ID = 'V-7' as const;

export interface CameraRates {
  readonly pCam: number;
  readonly rCam: number;
}

/**
 * With c = cos(alpha), s = sin(alpha) (camera tilted up by alpha degrees
 * around body y):
 *   p_cam =  c*p - s*r
 *   r_cam =  s*p + c*r
 * The transform is orthonormal, so p_cam^2 + q^2 + r_cam^2 = p^2 + q^2 + r^2.
 * Input and output share the unit of the body rates (deg/s for SetpointStream).
 */
export function applyCameraTransform(rollDps: number, yawDps: number, cameraAngleDeg: number): CameraRates {
  const rad = (cameraAngleDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return {
    pCam: c * rollDps - s * yawDps,
    rCam: s * rollDps + c * yawDps,
  };
}
