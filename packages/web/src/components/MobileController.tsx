import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Compass,
  Hand,
  LogOut,
  RotateCcw,
  Settings,
  Smartphone,
  Wifi,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import {
  ControlInput,
  getCarColor,
  getCarSpec,
  RaceSnapshot,
  RoomState,
  VehicleState,
} from '@apex-grid/shared';
import { getSocket } from '../services/socket';
import { formatOrdinal } from '../utils/format';

interface MobileControllerProps {
  room: RoomState;
  playerId: string;
  onLeave: () => void;
}

type SteerMode = 'wheel' | 'buttons' | 'slider' | 'motion';

export const MobileController: React.FC<MobileControllerProps> = ({ room, playerId, onLeave }) => {
  const [connected, setConnected] = useState(true);
  const [pingMs, setPingMs] = useState(0);
  const [snapshot, setSnapshot] = useState<RaceSnapshot | null>(null);
  const [steerMode, setSteerMode] = useState<SteerMode>('wheel');
  const [sensitivity, setSensitivity] = useState(1.25);
  const [deadzone, setDeadzone] = useState(0.06);
  const [motionStatus, setMotionStatus] = useState<string>('Tap to enable tilt steering');
  const [motionEnabled, setMotionEnabled] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [vibrateEnabled, setVibrateEnabled] = useState(true);

  // Live visual state
  const [visualSteer, setVisualSteer] = useState(0);
  const [gasPressed, setGasPressed] = useState(false);
  const [brakePressed, setBrakePressed] = useState(false);
  const [handbrakePressed, setHandbrakePressed] = useState(false);
  const [isPortrait, setIsPortrait] = useState(
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false
  );

  // Refs for low-latency input streaming (30 Hz) without React re-render overhead
  const inputRef = useRef({
    steering: 0,
    throttle: 0,
    brake: 0,
    handbrake: false,
    boost: false,
    shiftUp: false,
    shiftDown: false,
    reset: false,
  });
  const seqRef = useRef(1);
  const wheelPointerIdRef = useRef<number | null>(null);
  const wheelCenterRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const btnLeftRef = useRef(false);
  const btnRightRef = useRef(false);
  const motionBaselineRef = useRef<number>(0);
  const motionSmoothedRef = useRef<number>(0);
  const lastCollisionVibeRef = useRef<number>(0);

  const player = room.players.find((p) => p.id === playerId);
  const color = getCarColor(player?.colorId ?? 'corsa-red');
  const car = getCarSpec(player?.carId ?? 'stratos-rs');
  const myVehicle: VehicleState | undefined = snapshot?.vehicles.find((v) => v.playerId === playerId);
  const isManual = room.settings.assists.transmission === 'manual';

  // Socket lifecycle, snapshot listening, and latency ping
  useEffect(() => {
    const socket = getSocket();
    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    const onSnapshot = (snap: RaceSnapshot) => {
      setSnapshot(snap);
      const mine = snap.vehicles.find((v) => v.playerId === playerId);
      if (mine && vibrateEnabled && mine.collisionIntensity > 0.35) {
        const now = Date.now();
        if (now - lastCollisionVibeRef.current > 240) {
          lastCollisionVibeRef.current = now;
          navigator.vibrate?.(Math.round(45 + mine.collisionIntensity * 90));
        }
      }
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('race:snapshot', onSnapshot);

    const pingInterval = setInterval(() => {
      const t0 = Date.now();
      socket.emit('ping:check', t0, () => {
        const rtt = Math.max(1, Date.now() - t0);
        setPingMs(rtt);
        socket.emit('ping:report', rtt);
      });
    }, 2500);

    return () => {
      clearInterval(pingInterval);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('race:snapshot', onSnapshot);
    };
  }, [playerId, vibrateEnabled]);

  // Attempt automatic landscape orientation lock & track portrait state
  useEffect(() => {
    const orientation = window.screen?.orientation as unknown as { lock?: (mode: string) => Promise<void> } | undefined;
    orientation?.lock?.('landscape')?.catch?.(() => {
      // iOS Safari & some browsers restrict programmatic lock; portrait overlay guides the user cleanly.
    });
    const checkPortrait = () => {
      setIsPortrait(window.innerHeight > window.innerWidth);
    };
    checkPortrait();
    window.addEventListener('resize', checkPortrait);
    window.addEventListener('orientationchange', checkPortrait);
    return () => {
      window.removeEventListener('resize', checkPortrait);
      window.removeEventListener('orientationchange', checkPortrait);
    };
  }, []);

  // Fixed 33 Hz input transmission loop
  useEffect(() => {
    const socket = getSocket();
    const interval = setInterval(() => {
      if (room.phase !== 'countdown' && room.phase !== 'racing') return;

      // Update button steering smoothly toward target
      if (steerMode === 'buttons') {
        const target = (btnRightRef.current ? 1 : 0) - (btnLeftRef.current ? 1 : 0);
        inputRef.current.steering += (target - inputRef.current.steering) * 0.38;
        setVisualSteer(inputRef.current.steering);
      } else if (steerMode === 'wheel' && wheelPointerIdRef.current === null) {
        // Spring return wheel to center when released
        if (Math.abs(inputRef.current.steering) > 0.005) {
          inputRef.current.steering *= 0.72;
          setVisualSteer(inputRef.current.steering);
        } else if (inputRef.current.steering !== 0) {
          inputRef.current.steering = 0;
          setVisualSteer(0);
        }
      }

      const payload: ControlInput = {
        seq: seqRef.current++,
        timestamp: Date.now(),
        steering: Math.max(-1, Math.min(1, inputRef.current.steering * (steerMode === 'motion' || steerMode === 'slider' ? 1 : sensitivity))),
        throttle: inputRef.current.throttle,
        brake: inputRef.current.brake,
        handbrake: inputRef.current.handbrake,
        boost: inputRef.current.boost,
        shiftUp: inputRef.current.shiftUp,
        shiftDown: inputRef.current.shiftDown,
        reset: inputRef.current.reset,
      };
      socket.emit('player:input', payload);

      // Clear edge-triggered actions
      inputRef.current.boost = false;
      inputRef.current.shiftUp = false;
      inputRef.current.shiftDown = false;
      inputRef.current.reset = false;
    }, 30);

    return () => clearInterval(interval);
  }, [room.phase, steerMode, sensitivity]);

  // Clear stuck inputs/pointers on orientation change, blur, or backgrounding
  useEffect(() => {
    const resetActiveInputs = () => {
      wheelPointerIdRef.current = null;
      btnLeftRef.current = false;
      btnRightRef.current = false;
      inputRef.current.steering = 0;
      inputRef.current.throttle = 0;
      inputRef.current.brake = 0;
      inputRef.current.handbrake = false;
      motionSmoothedRef.current = 0;
      setVisualSteer(0);
      setGasPressed(false);
      setBrakePressed(false);
      setHandbrakePressed(false);
    };
    const onVisibility = () => {
      if (document.hidden) resetActiveInputs();
    };
    window.addEventListener('orientationchange', resetActiveInputs);
    window.addEventListener('blur', resetActiveInputs);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('orientationchange', resetActiveInputs);
      window.removeEventListener('blur', resetActiveInputs);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Device orientation listener for motion steering
  useEffect(() => {
    if (steerMode !== 'motion' || !motionEnabled) return;

    const handleOrientation = (e: DeviceOrientationEvent) => {
      // In landscape mode, beta (front-back tilt) acts like turning a steering wheel
      const rawAngle = window.innerWidth >= window.innerHeight ? (e.beta ?? 0) : (e.gamma ?? 0);
      const orientationSign = window.screen.orientation?.angle === 270 ? -1 : 1;
      const relative = (rawAngle - motionBaselineRef.current) * orientationSign;
      const normalized = Math.max(-1, Math.min(1, (relative / 28) * sensitivity));
      const withDeadzone = Math.abs(normalized) < deadzone ? 0 : normalized;
      // Low-pass smoothing to remove sensor jitter without sluggishness
      motionSmoothedRef.current += (withDeadzone - motionSmoothedRef.current) * 0.35;
      inputRef.current.steering = motionSmoothedRef.current;
      setVisualSteer(motionSmoothedRef.current);
    };

    window.addEventListener('deviceorientation', handleOrientation, true);
    return () => window.removeEventListener('deviceorientation', handleOrientation, true);
  }, [steerMode, motionEnabled, sensitivity, deadzone]);

  const requestMotionPermission = useCallback(async () => {
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      setMotionStatus('Motion sensors not supported on this device. Using touch steering.');
      setSteerMode('wheel');
      return;
    }

    const DOE = DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };

    try {
      if (typeof DOE.requestPermission === 'function') {
        const res = await DOE.requestPermission();
        if (res !== 'granted') {
          setMotionStatus('Motion permission denied. Touch steering remains active.');
          setSteerMode('wheel');
          return;
        }
      }
      setMotionEnabled(true);
      setSteerMode('motion');
      setMotionStatus('Tilt active — tap Calibrate while holding level');
    } catch {
      setMotionStatus('Motion unavailable (HTTPS required on mobile). Using touch.');
      setSteerMode('wheel');
    }
  }, []);

  const calibrateMotion = () => {
    const capture = (e: DeviceOrientationEvent) => {
      motionBaselineRef.current = window.innerWidth >= window.innerHeight ? (e.beta ?? 0) : (e.gamma ?? 0);
      motionSmoothedRef.current = 0;
      inputRef.current.steering = 0;
      setVisualSteer(0);
      window.removeEventListener('deviceorientation', capture, true);
      setMotionStatus('Neutral angle calibrated!');
    };
    window.addEventListener('deviceorientation', capture, true);
    navigator.vibrate?.(30);
  };

  // Toggle Ready while in lobby
  const toggleReady = () => {
    const socket = getSocket();
    socket.emit('player:update', { isReady: !player?.isReady });
    navigator.vibrate?.(25);
  };

  // Virtual steering wheel drag handlers
  const handleWheelPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (steerMode !== 'wheel') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    wheelPointerIdRef.current = e.pointerId;
    const rect = e.currentTarget.getBoundingClientRect();
    wheelCenterRef.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    updateWheelFromPointer(e.clientX, rect.width);
  };

  const handleWheelPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (wheelPointerIdRef.current !== e.pointerId) return;
    const rect = e.currentTarget.getBoundingClientRect();
    updateWheelFromPointer(e.clientX, rect.width);
  };

  const handleWheelPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (wheelPointerIdRef.current === e.pointerId) {
      wheelPointerIdRef.current = null;
    }
  };

  const updateWheelFromPointer = (clientX: number, width: number) => {
    const dx = clientX - wheelCenterRef.current.x;
    const maxRange = Math.max(55, width * 0.34);
    const val = Math.max(-1, Math.min(1, dx / maxRange));
    inputRef.current.steering = val;
    setVisualSteer(val);
  };

  // Lobby waiting view on phone
  if (room.phase === 'lobby') {
    return (
      <div className="mobile-join-page" style={{ justifyContent: 'center' }}>
        <div className="mobile-join-card glass-strong" style={{ textAlign: 'center', gap: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="display-font" style={{ fontSize: 18, color: 'var(--text-secondary)' }}>
              ROOM {room.code}
            </span>
            <button className="btn btn-ghost btn-sm" onClick={onLeave}>
              <LogOut size={15} /> Leave
            </button>
          </div>

          <div
            style={{
              height: 8,
              borderRadius: 99,
              background: color.hex,
              boxShadow: `0 0 18px ${color.hex}`,
            }}
          />

          <div>
            <div className="display-font" style={{ fontSize: 36, fontWeight: 700, lineHeight: 1.05 }}>
              {player?.name ?? 'Driver'} #{player?.number ?? 1}
            </div>
            <div style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 4 }}>
              {car.name} · {color.name}
            </div>
          </div>

          <div style={{ background: 'rgba(255,255,255,0.05)', borderRadius: 12, padding: 12, fontSize: 13, color: '#cbd5e1' }}>
            <Smartphone size={18} color="#f43f5e" style={{ marginBottom: 4 }} />
            <div>Rotate your phone to <strong>landscape</strong> for the best steering &amp; pedal layout when the race starts.</div>
          </div>

          <button
            className={`btn btn-lg ${player?.isReady ? 'btn-success' : 'btn-primary'}`}
            onClick={toggleReady}
            style={{ width: '100%' }}
          >
            <CheckCircle2 size={20} />
            {player?.isReady ? 'READY! (TAP TO CANCEL)' : 'TAP WHEN READY'}
          </button>

          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            Waiting for host to start the race on the main display…
          </div>
        </div>
      </div>
    );
  }

  // Post-race mobile summary
  if (room.phase === 'finished') {
    const myResult = room.results.find((r) => r.playerId === playerId);
    return (
      <div className="mobile-join-page" style={{ justifyContent: 'center' }}>
        <div className="mobile-join-card glass-strong" style={{ textAlign: 'center', gap: 16 }}>
          <div className="display-font" style={{ fontSize: 16, letterSpacing: '0.14em', color: '#fbbf24' }}>
            CHECKERED FLAG
          </div>
          <div className="display-font" style={{ fontSize: 58, fontWeight: 700, lineHeight: 1 }}>
            {myResult ? formatOrdinal(myResult.position) : 'DONE'}
          </div>
          <div style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
            Look at the main screen for full standings, rematch, or return to lobby.
          </div>
          <button className="btn btn-secondary" onClick={onLeave}>
            <LogOut size={16} /> Leave Room
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="controller-root"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Automatic landscape requirement overlay when held upright */}
      {isPortrait && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 120,
            background: 'rgba(8, 11, 16, 0.96)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            textAlign: 'center',
            padding: 28,
            gap: 16,
          }}
        >
          <Smartphone size={54} color="#f43f5e" style={{ transform: 'rotate(90deg)' }} />
          <div className="display-font" style={{ fontSize: 30, fontWeight: 700, letterSpacing: '0.06em' }}>
            ROTATE TO LANDSCAPE
          </div>
          <p style={{ fontSize: 14, color: 'var(--text-secondary)', maxWidth: 280 }}>
            Turn your phone sideways to unlock the full two-handed steering wheel, pedals, and Nitro Boost controller.
          </p>
        </div>
      )}

      {/* Reconnect overlay */}
      {!connected && (
        <div className="modal-backdrop" style={{ zIndex: 90 }}>
          <div className="modal-panel glass-strong" style={{ maxWidth: 340, textAlign: 'center' }}>
            <WifiOff size={36} color="#ef4444" style={{ margin: '0 auto' }} />
            <div className="display-font" style={{ fontSize: 24 }}>RECONNECTING…</div>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              Your car is coasting safely while we restore your connection.
            </p>
          </div>
        </div>
      )}

      {/* Controller Top Bar */}
      <div className="ctrl-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ width: 10, height: 10, borderRadius: '50%', background: color.hex }} />
          <strong style={{ maxWidth: 110, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {player?.name ?? 'Driver'}
          </strong>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, color: pingMs < 90 ? '#4ade80' : '#fbbf24' }}>
            <Wifi size={12} /> {pingMs}ms
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 19 }}>
          <span style={{ color: '#fbbf24' }}>{myVehicle ? formatOrdinal(myVehicle.position) : '—'}</span>
          <span>L{Math.min(room.settings.laps, myVehicle?.lap ?? 1)}/{room.settings.laps}</span>
          <span>{Math.round(myVehicle?.speedKmh ?? 0)} <span style={{ fontSize: 11, color: '#94a3b8' }}>KM/H</span></span>
          <span style={{ background: 'var(--accent)', padding: '1px 8px', borderRadius: 6, fontSize: 16 }}>
            {myVehicle?.gear === -1 ? 'R' : myVehicle?.gear ?? 1}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => {
              inputRef.current.reset = true;
              navigator.vibrate?.(30);
            }}
            title="Reset car onto track"
          >
            <RotateCcw size={15} />
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => setSettingsOpen(true)} title="Controller settings">
            <Settings size={15} />
          </button>
        </div>
      </div>

      {/* Main Two-Handed Landscape Layout */}
      <div className="ctrl-body">
        {/* LEFT: Steering Zone */}
        <div
          className="ctrl-steering-zone"
          onPointerDown={steerMode === 'wheel' ? handleWheelPointerDown : undefined}
          onPointerMove={steerMode === 'wheel' ? handleWheelPointerMove : undefined}
          onPointerUp={steerMode === 'wheel' ? handleWheelPointerUp : undefined}
          onPointerCancel={steerMode === 'wheel' ? handleWheelPointerUp : undefined}
        >
          {steerMode === 'buttons' ? (
            <div className="ctrl-steer-btn-row">
              <button
                className={`ctrl-steer-btn ${visualSteer < -0.15 ? 'active' : ''}`}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  btnLeftRef.current = true;
                }}
                onPointerUp={() => { btnLeftRef.current = false; }}
                onPointerCancel={() => { btnLeftRef.current = false; }}
              >
                ◀
              </button>
              <button
                className={`ctrl-steer-btn ${visualSteer > 0.15 ? 'active' : ''}`}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  btnRightRef.current = true;
                }}
                onPointerUp={() => { btnRightRef.current = false; }}
                onPointerCancel={() => { btnRightRef.current = false; }}
              >
                ▶
              </button>
            </div>
          ) : steerMode === 'slider' ? (
            <div style={{ width: '88%', display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center' }}>
              <input
                type="range"
                min={-1}
                max={1}
                step={0.02}
                value={visualSteer}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  inputRef.current.steering = v;
                  setVisualSteer(v);
                }}
                onPointerUp={() => {
                  inputRef.current.steering = 0;
                  setVisualSteer(0);
                }}
                onTouchEnd={() => {
                  inputRef.current.steering = 0;
                  setVisualSteer(0);
                }}
                style={{ width: '100%', height: 34, accentColor: '#e11d48' }}
              />
              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                Slide left / right — auto-centers on release
              </div>
            </div>
          ) : (
            <>
              <div
                className="ctrl-wheel-ring"
                style={{ transform: `rotate(${visualSteer * 72}deg)` }}
              >
                <div className="ctrl-wheel-marker" />
                <div className="ctrl-wheel-spoke-h" />
                <div className="ctrl-wheel-spoke-v" />
                <div className="ctrl-wheel-hub">#{player?.number ?? 1}</div>
              </div>
              {steerMode === 'motion' && (
                <button
                  className="btn btn-secondary btn-sm"
                  style={{ position: 'absolute', bottom: 10 }}
                  onClick={calibrateMotion}
                >
                  <Compass size={14} /> Calibrate Center
                </button>
              )}
              {steerMode === 'wheel' && (
                <div style={{ position: 'absolute', bottom: 8, fontSize: 11, color: 'var(--text-secondary)' }}>
                  Drag left / right to steer
                </div>
              )}
            </>
          )}

          {/* Quick well-arranged 4-mode controller switcher */}
          <div style={{ position: 'absolute', top: 8, left: 8, display: 'flex', gap: 4 }}>
            <button
              className={`chip ${steerMode === 'wheel' ? 'active' : ''}`}
              style={{ padding: '4px 8px', fontSize: 10 }}
              onClick={() => setSteerMode('wheel')}
            >
              Wheel
            </button>
            <button
              className={`chip ${steerMode === 'buttons' ? 'active' : ''}`}
              style={{ padding: '4px 8px', fontSize: 10 }}
              onClick={() => setSteerMode('buttons')}
            >
              L/R
            </button>
            <button
              className={`chip ${steerMode === 'slider' ? 'active' : ''}`}
              style={{ padding: '4px 8px', fontSize: 10 }}
              onClick={() => setSteerMode('slider')}
            >
              Slider
            </button>
            <button
              className={`chip ${steerMode === 'motion' ? 'active' : ''}`}
              style={{ padding: '4px 8px', fontSize: 10 }}
              onClick={requestMotionPermission}
            >
              Tilt
            </button>
          </div>
        </div>

        {/* RIGHT: Nitro Boost (5s + cooldown), Handbrake & Pedals */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minHeight: 0 }}>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="btn btn-sm"
              disabled={(myVehicle?.boostCooldownMs ?? 0) > 0 && !myVehicle?.boostActive}
              style={{
                flex: 1.35,
                padding: '9px 10px',
                fontSize: 12,
                background: myVehicle?.boostActive
                  ? 'linear-gradient(135deg, #38bdf8, #0284c7)'
                  : (myVehicle?.boostCooldownMs ?? 0) > 0
                  ? 'rgba(255,255,255,0.08)'
                  : 'linear-gradient(135deg, #f59e0b, #ea580c)',
                color: '#fff',
                boxShadow: myVehicle?.boostActive ? '0 0 18px rgba(56,189,248,0.65)' : undefined,
              }}
              onPointerDown={() => {
                inputRef.current.boost = true;
                navigator.vibrate?.(45);
              }}
            >
              <Zap size={14} />
              {myVehicle?.boostActive
                ? `BOOST ${(myVehicle.boostRemainingMs / 1000).toFixed(1)}s`
                : (myVehicle?.boostCooldownMs ?? 0) > 0
                ? `${Math.ceil((myVehicle?.boostCooldownMs ?? 0) / 1000)}s`
                : 'NITRO 5s'}
            </button>
            <button
              className={`btn btn-sm ${handbrakePressed ? 'btn-primary' : 'btn-secondary'}`}
              style={{ flex: 0.9, padding: '8px 10px', fontSize: 11 }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                inputRef.current.handbrake = true;
                setHandbrakePressed(true);
              }}
              onPointerUp={() => {
                inputRef.current.handbrake = false;
                setHandbrakePressed(false);
              }}
              onPointerCancel={() => {
                inputRef.current.handbrake = false;
                setHandbrakePressed(false);
              }}
            >
              <Hand size={13} /> DRIFT
            </button>
            {isManual && (
              <>
                <button
                  className="btn btn-secondary btn-sm"
                  onPointerDown={() => { inputRef.current.shiftDown = true; navigator.vibrate?.(18); }}
                >
                  GEAR −
                </button>
                <button
                  className="btn btn-secondary btn-sm"
                  onPointerDown={() => { inputRef.current.shiftUp = true; navigator.vibrate?.(18); }}
                >
                  GEAR +
                </button>
              </>
            )}
          </div>

          <div className="ctrl-pedals-zone" style={{ flex: 1 }}>
            <button
              className={`pedal-btn pedal-brake ${brakePressed ? 'pressed' : ''}`}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                inputRef.current.brake = 1;
                setBrakePressed(true);
              }}
              onPointerUp={() => {
                inputRef.current.brake = 0;
                setBrakePressed(false);
              }}
              onPointerCancel={() => {
                inputRef.current.brake = 0;
                setBrakePressed(false);
              }}
            >
              <span style={{ fontSize: 13 }}>BRAKE</span>
              <div className="pedal-ribs">
                <div className="pedal-rib" />
                <div className="pedal-rib" />
                <div className="pedal-rib" />
                <div className="pedal-rib" />
              </div>
              <span style={{ fontSize: 11, opacity: 0.75 }}>{brakePressed ? '100%' : '0%'}</span>
            </button>

            <button
              className={`pedal-btn pedal-gas ${gasPressed ? 'pressed' : ''}`}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                inputRef.current.throttle = 1;
                setGasPressed(true);
              }}
              onPointerUp={() => {
                inputRef.current.throttle = 0;
                setGasPressed(false);
              }}
              onPointerCancel={() => {
                inputRef.current.throttle = 0;
                setGasPressed(false);
              }}
            >
              <span style={{ fontSize: 15 }}>GAS</span>
              <div className="pedal-ribs">
                <div className="pedal-rib" />
                <div className="pedal-rib" />
                <div className="pedal-rib" />
                <div className="pedal-rib" />
                <div className="pedal-rib" />
              </div>
              <span style={{ fontSize: 11, opacity: 0.75 }}>{gasPressed ? '100%' : '0%'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Controller Settings Drawer */}
      {settingsOpen && (
        <div className="modal-backdrop" onClick={() => setSettingsOpen(false)}>
          <div className="modal-panel glass-strong" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 className="display-font" style={{ fontSize: 24 }}>CONTROLLER SETTINGS</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setSettingsOpen(false)}><X size={18} /></button>
            </div>

            <div className="setting-row">
              <span className="setting-label">Steering Mode</span>
              <div className="chip-group">
                <button className={`chip ${steerMode === 'wheel' ? 'active' : ''}`} onClick={() => setSteerMode('wheel')}>
                  Virtual Wheel
                </button>
                <button className={`chip ${steerMode === 'buttons' ? 'active' : ''}`} onClick={() => setSteerMode('buttons')}>
                  L/R Buttons
                </button>
                <button className={`chip ${steerMode === 'slider' ? 'active' : ''}`} onClick={() => setSteerMode('slider')}>
                  Precision Slider
                </button>
                <button className={`chip ${steerMode === 'motion' ? 'active' : ''}`} onClick={requestMotionPermission}>
                  Motion Tilt
                </button>
              </div>
              <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{motionStatus}</span>
            </div>

            <div className="setting-row">
              <span className="setting-label">Steering Sensitivity ({sensitivity.toFixed(2)}x)</span>
              <input
                type="range"
                min={0.7}
                max={2.0}
                step={0.05}
                value={sensitivity}
                onChange={(e) => setSensitivity(parseFloat(e.target.value))}
                style={{ padding: 0 }}
              />
            </div>

            <div className="setting-row">
              <span className="setting-label">Motion Dead Zone ({Math.round(deadzone * 100)}%)</span>
              <input
                type="range"
                min={0}
                max={0.2}
                step={0.01}
                value={deadzone}
                onChange={(e) => setDeadzone(parseFloat(e.target.value))}
                style={{ padding: 0 }}
              />
            </div>

            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 14 }}>
              <span>Vibration feedback</span>
              <input
                type="checkbox"
                checked={vibrateEnabled}
                onChange={(e) => setVibrateEnabled(e.target.checked)}
              />
            </label>

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
              <button className="btn btn-ghost btn-sm" onClick={onLeave}>
                <LogOut size={15} /> Leave Race
              </button>
              <button className="btn btn-primary btn-sm" onClick={() => setSettingsOpen(false)}>DONE</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
