/**
 * Tilt detection for forehead play.
 *
 * facing: +1 = screen toward the ceiling (tilt UP / pass),
 *         -1 = screen toward the floor (tilt DOWN / correct),
 *          0 = screen vertical (neutral, phone on the forehead).
 *
 * Works from accelerometer gravity or from DeviceOrientation beta/gamma.
 * Device axes stay fixed to the portrait body, so the same facing value
 * is valid in landscape-left and landscape-right.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AdivinaTilt = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const DEG = Math.PI / 180;

  const DEFAULTS = {
    actionThreshold: 0.48,
    neutralThreshold: 0.30,
    holdMs: 70,
    debounceMs: 320,
    smooth: 0.45,
  };

  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }

  /** Screen-normal vertical component from orientation angles. +sky, -ground. */
  function facingFromOrientation(beta, gamma) {
    if (!Number.isFinite(beta) || !Number.isFinite(gamma)) return null;
    return Math.cos(beta * DEG) * Math.cos(gamma * DEG);
  }

  /**
   * Normalize accelerationIncludingGravity into a spec-like frame:
   * flat, screen up => z positive.
   * iOS reports the opposite sign, so callers pass invert=true there.
   */
  function normalizeGravity(gx, gy, gz, invert) {
    const sign = invert ? -1 : 1;
    return {
      x: (Number(gx) || 0) * sign,
      y: (Number(gy) || 0) * sign,
      z: (Number(gz) || 0) * sign,
    };
  }

  function facingFromGravity(gx, gy, gz, invert) {
    const g = normalizeGravity(gx, gy, gz, invert);
    const mag = Math.hypot(g.x, g.y, g.z);
    if (mag < 4) return null;
    return {
      facing: clamp(g.z / mag, -1, 1),
      landscape: Math.abs(g.x) > Math.abs(g.y) + 1.2,
      magnitude: mag,
      gravity: g,
    };
  }

  function normalizeAngle(angle) {
    if (!Number.isFinite(angle)) return null;
    return ((angle % 360) + 360) % 360;
  }

  function isLandscapeAngle(angle) {
    const a = normalizeAngle(angle);
    return a === 90 || a === 270;
  }

  function landscapeSide(angle) {
    const a = normalizeAngle(angle);
    if (a === 90) return "landscape-primary";
    if (a === 270) return "landscape-secondary";
    if (a === 0) return "portrait";
    if (a === 180) return "portrait-upside-down";
    return "unknown";
  }

  function createTiltTracker(options) {
    const cfg = Object.assign({}, DEFAULTS, options || {});
    let facing = 0;
    let armed = true;
    let pending = null;
    let pendingSince = 0;
    let lastActionAt = -Infinity;
    let lastSide = "unknown";

    function reset() {
      facing = 0;
      armed = true;
      pending = null;
      pendingSince = 0;
      lastActionAt = -Infinity;
    }

    function readSample(sample) {
      let nextFacing = null;
      let landscape = false;
      let side = lastSide;

      if (sample && Number.isFinite(sample.orientationAngle)) {
        side = landscapeSide(sample.orientationAngle);
        lastSide = side;
        landscape = isLandscapeAngle(sample.orientationAngle);
      }

      if (sample && Number.isFinite(sample.facing)) {
        nextFacing = clamp(sample.facing, -1, 1);
      } else if (sample && Number.isFinite(sample.gz)) {
        const motion = facingFromGravity(sample.gx, sample.gy, sample.gz, !!sample.invertGravity);
        if (motion) {
          nextFacing = motion.facing;
          if (!Number.isFinite(sample.orientationAngle)) landscape = motion.landscape;
        }
      } else if (sample && Number.isFinite(sample.beta) && Number.isFinite(sample.gamma)) {
        nextFacing = facingFromOrientation(sample.beta, sample.gamma);
      }

      if (sample && typeof sample.landscape === "boolean") landscape = sample.landscape;

      return { facing: nextFacing, landscape, side };
    }

    function update(sample, nowMs) {
      const now = Number.isFinite(nowMs) ? nowMs : Date.now();
      const parsed = readSample(sample || {});
      if (parsed.facing == null) {
        return {
          action: null,
          facing,
          armed,
          landscape: parsed.landscape,
          side: parsed.side,
          heldUp: parsed.landscape && Math.abs(facing) < cfg.neutralThreshold,
        };
      }

      facing = facing + (parsed.facing - facing) * cfg.smooth;

      const heldUp = parsed.landscape && Math.abs(facing) < cfg.neutralThreshold + 0.08;

      if (!armed) {
        if (Math.abs(facing) <= cfg.neutralThreshold) {
          armed = true;
          pending = null;
        }
        return { action: null, facing, armed, landscape: parsed.landscape, side: parsed.side, heldUp };
      }

      let intent = null;
      if (facing <= -cfg.actionThreshold) intent = "correct";
      else if (facing >= cfg.actionThreshold) intent = "pass";

      if (!intent) {
        pending = null;
        return { action: null, facing, armed, landscape: parsed.landscape, side: parsed.side, heldUp };
      }

      if (pending !== intent) {
        pending = intent;
        pendingSince = now;
        return { action: null, facing, armed, landscape: parsed.landscape, side: parsed.side, heldUp };
      }

      if (now - pendingSince < cfg.holdMs) {
        return { action: null, facing, armed, landscape: parsed.landscape, side: parsed.side, heldUp };
      }

      if (now - lastActionAt < cfg.debounceMs) {
        return { action: null, facing, armed, landscape: parsed.landscape, side: parsed.side, heldUp };
      }

      armed = false;
      pending = null;
      lastActionAt = now;
      return {
        action: intent,
        facing,
        armed,
        landscape: parsed.landscape,
        side: parsed.side,
        heldUp,
      };
    }

    return {
      update,
      reset,
      getFacing: function () { return facing; },
      isArmed: function () { return armed; },
    };
  }

  /** Phone is upright enough, in landscape, to start the round. */
  function isHeldUp(sample, facingHint) {
    const trackerFacing = Number.isFinite(facingHint) ? facingHint : null;
    let facing = trackerFacing;
    let landscape = false;

    if (sample && Number.isFinite(sample.orientationAngle)) {
      landscape = isLandscapeAngle(sample.orientationAngle);
    }
    if (sample && Number.isFinite(sample.facing)) facing = sample.facing;
    else if (facing == null && sample && Number.isFinite(sample.gz)) {
      const motion = facingFromGravity(sample.gx, sample.gy, sample.gz, !!sample.invertGravity);
      if (motion) {
        facing = motion.facing;
        if (!Number.isFinite(sample.orientationAngle)) landscape = motion.landscape;
      }
    } else if (facing == null && sample) {
      facing = facingFromOrientation(sample.beta, sample.gamma);
    }
    if (sample && typeof sample.landscape === "boolean") landscape = sample.landscape;
    if (facing == null) return false;
    return landscape && Math.abs(facing) < 0.38;
  }

  return {
    DEFAULTS,
    facingFromOrientation,
    facingFromGravity,
    normalizeGravity,
    isLandscapeAngle,
    landscapeSide,
    createTiltTracker,
    isHeldUp,
  };
});
