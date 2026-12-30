import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Flag,
  HelpCircle,
  Play,
  Settings,
  Smartphone,
  Timer,
  Users,
} from 'lucide-react';
import {
  ControlInput,
  CreateRoomResponse,
  JoinRoomResponse,
  NetworkInfo,
  normalizeRoomCode,
  RaceSnapshot,
  RoomState,
  UpdateSettingsPayload,
} from '@apex-grid/shared';
import { soundEngine } from './audio/soundEngine';
import { LobbyView } from './components/LobbyView';
import { MobileController } from './components/MobileController';
import { MobileJoin } from './components/MobileJoin';
import { HowToPlayModal, SettingsModal } from './components/Modals';
import { RaceHud } from './components/RaceHud';
import { ResultsModal } from './components/ResultsModal';
import { CameraMode, GraphicsQuality, ProjectedLabel, RaceRenderer } from './engine/raceRenderer';
import { getSocket } from './services/socket';

type AppView = 'home' | 'lobby' | 'race' | 'join' | 'controller';

const CAMERA_MODES: CameraMode[] = ['broadcast', 'pack_chase', 'leader', 'overview'];

function parseInitialRoute(): { view: AppView; roomCode?: string } {
  const path = window.location.pathname;
  const joinMatch = path.match(/^\/join\/([A-Za-z0-9]+)\/?$/i);
  if (joinMatch) return { view: 'join', roomCode: normalizeRoomCode(joinMatch[1]) };
  if (/^\/join\/?$/i.test(path)) return { view: 'join' };
  const lobbyMatch = path.match(/^\/lobby\/([A-Za-z0-9]+)\/?$/i);
  if (lobbyMatch) return { view: 'lobby', roomCode: normalizeRoomCode(lobbyMatch[1]) };
  return { view: 'home' };
}

export const App: React.FC = () => {
  const initial = parseInitialRoute();
  const [view, setView] = useState<AppView>(initial.view);
  const [joinCodeHint, setJoinCodeHint] = useState<string>(initial.roomCode ?? '');
  const [room, setRoom] = useState<RoomState | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [localKeyboardPlayerId, setLocalKeyboardPlayerId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<RaceSnapshot | null>(null);
  const [labels, setLabels] = useState<ProjectedLabel[]>([]);
  const [networkInfo, setNetworkInfo] = useState<NetworkInfo | null>(null);
  const [cameraMode, setCameraMode] = useState<CameraMode>('broadcast');
  const [quality, setQuality] = useState<GraphicsQuality>('high');
  const [volume, setVolume] = useState(0.65);
  const [muted, setMuted] = useState(false);
  const [showHowToPlay, setShowHowToPlay] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<RaceRenderer | null>(null);
  const keysRef = useRef<Set<string>>(new Set());
  const kbSeqRef = useRef(1);
  const lastPhaseRef = useRef<string>('lobby');

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 3500);
  }, []);

  // Fetch LAN / public URL info for QR code generation
  useEffect(() => {
    fetch('/api/network-info')
      .then((r) => (r.ok ? r.json() : null))
      .then((info: NetworkInfo | null) => {
        if (info) setNetworkInfo(info);
      })
      .catch(() => {});
  }, []);

  // Initialize Three.js renderer only for desktop display views (phones skip 3D entirely!)
  const isPhoneView = view === 'join' || view === 'controller';

  useEffect(() => {
    if (isPhoneView || !canvasMountRef.current) return;

    const renderer = new RaceRenderer(canvasMountRef.current, {
      onLabelsUpdate: (nextLabels) => setLabels(nextLabels),
      onWebglError: (msg) => setWebglError(msg),
    });
    renderer.setQuality(quality);
    renderer.setMode(view === 'race' ? 'race' : 'showcase');
    rendererRef.current = renderer;

    return () => {
      renderer.dispose();
      rendererRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPhoneView]);

  // Keep renderer mode & players synchronized
  useEffect(() => {
    if (!rendererRef.current) return;
    rendererRef.current.setMode(view === 'race' ? 'race' : 'showcase');
  }, [view]);

  useEffect(() => {
    if (rendererRef.current && room) {
      rendererRef.current.syncPlayers(room.players);
    }
  }, [room]);

  useEffect(() => {
    rendererRef.current?.setQuality(quality);
  }, [quality]);

  useEffect(() => {
    rendererRef.current?.setCameraMode(cameraMode);
  }, [cameraMode]);

  // Socket.IO room & snapshot subscriptions
  useEffect(() => {
    const socket = getSocket();

    const onRoomState = (nextRoom: RoomState) => {
      setRoom(nextRoom);
      if (nextRoom.phase !== lastPhaseRef.current) {
        if (nextRoom.phase === 'countdown') {
          soundEngine.resetCountdown();
        } else if (nextRoom.phase === 'finished') {
          soundEngine.playFinishFanfare();
        }
        lastPhaseRef.current = nextRoom.phase;
      }

      if (view === 'lobby' && (nextRoom.phase === 'countdown' || nextRoom.phase === 'racing')) {
        setView('race');
      } else if (view === 'race' && nextRoom.phase === 'lobby') {
        setSnapshot(null);
        setLabels([]);
        soundEngine.updateTelemetry({ active: false, rpm: 0, throttle: 0, speedKmh: 0, slipRatio: 0, gear: 1, collisionIntensity: 0 });
        setView('lobby');
      }
    };

    const onSnapshot = (snap: RaceSnapshot) => {
      setSnapshot(snap);
      rendererRef.current?.applySnapshot(snap);

      // Drive procedural racing audio from focus car (leader or local keyboard player)
      if (!isPhoneView) {
        if (snap.phase === 'countdown') {
          const sec = Math.ceil(snap.countdownRemainingMs / 1000);
          soundEngine.playCountdown(Math.max(0, sec));
        } else if (snap.phase === 'racing') {
          soundEngine.playCountdown(0);
          const focus =
            (localKeyboardPlayerId && snap.vehicles.find((v) => v.playerId === localKeyboardPlayerId)) ||
            snap.vehicles.find((v) => v.position === 1) ||
            snap.vehicles[0];
          if (focus) {
            soundEngine.updateTelemetry({
              active: true,
              rpm: focus.rpm,
              throttle: focus.throttle,
              speedKmh: focus.speedKmh,
              slipRatio: focus.slipRatio,
              gear: focus.gear,
              collisionIntensity: focus.collisionIntensity,
            });
          }
        } else {
          soundEngine.updateTelemetry({ active: false, rpm: 0, throttle: 0, speedKmh: 0, slipRatio: 0, gear: 1, collisionIntensity: 0 });
        }
      }
    };

    socket.on('room:state', onRoomState);
    socket.on('race:snapshot', onSnapshot);

    // If URL opened directly on /lobby/CODE, try attaching as display
    if (initial.view === 'lobby' && initial.roomCode) {
      socket.emit('room:attach-display', initial.roomCode, (res: JoinRoomResponse) => {
        if (res.ok && res.room) {
          setRoom(res.room);
          if (res.room.phase === 'racing' || res.room.phase === 'countdown') {
            setView('race');
          }
        } else {
          showToast(res.error || 'Room expired or not found.');
          setView('home');
        }
      });
    }

    return () => {
      socket.off('room:state', onRoomState);
      socket.off('race:snapshot', onSnapshot);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, isPhoneView, localKeyboardPlayerId]);

  const cycleCamera = useCallback(() => {
    setCameraMode((prev) => CAMERA_MODES[(CAMERA_MODES.indexOf(prev) + 1) % CAMERA_MODES.length]);
  }, []);

  // Keyboard listener for laptop camera switching & optional local keyboard test driver
  useEffect(() => {
    const normalizeKey = (e: KeyboardEvent): string => {
      if (e.code) return e.code;
      const k = e.key.toLowerCase();
      if (k === 'w') return 'KeyW';
      if (k === 'a') return 'KeyA';
      if (k === 's') return 'KeyS';
      if (k === 'd') return 'KeyD';
      if (k === 'r') return 'KeyR';
      if (k === 'c') return 'KeyC';
      if (k === ' ') return 'Space';
      if (k === 'arrowup') return 'ArrowUp';
      if (k === 'arrowdown') return 'ArrowDown';
      if (k === 'arrowleft') return 'ArrowLeft';
      if (k === 'arrowright') return 'ArrowRight';
      return e.code || k;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const code = normalizeKey(e);
      if (
        view === 'race' &&
        (code === 'ArrowUp' ||
          code === 'ArrowDown' ||
          code === 'ArrowLeft' ||
          code === 'ArrowRight' ||
          code === 'Space')
      ) {
        e.preventDefault();
      }
      keysRef.current.add(code);
      if (code === 'KeyC' && view === 'race') {
        cycleCamera();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(normalizeKey(e));
    };
    const clearKeys = () => {
      keysRef.current.clear();
    };
    const onBlur = () => {
      if (!document.hasFocus()) clearKeys();
    };
    const onVisibilityChange = () => {
      if (document.hidden) clearKeys();
    };
    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [view, cycleCamera]);

  // Send local keyboard inputs to authoritative server when driving from laptop
  useEffect(() => {
    if (!localKeyboardPlayerId || view !== 'race') return;
    const socket = getSocket();
    let steerVal = 0;

    const timer = setInterval(() => {
      const k = keysRef.current;
      const left = k.has('ArrowLeft') || k.has('KeyA');
      const right = k.has('ArrowRight') || k.has('KeyD');
      const targetSteer = (right ? 1 : 0) - (left ? 1 : 0);
      steerVal += (targetSteer - steerVal) * 0.35;

      const throttle = k.has('ArrowUp') || k.has('KeyW') ? 1 : 0;
      const brake = k.has('ArrowDown') || k.has('KeyS') ? 1 : 0;
      const handbrake = k.has('Space');
      const boost = k.has('ShiftLeft') || k.has('ShiftRight') || k.has('KeyE');
      const reset = k.has('KeyR');

      const input: ControlInput = {
        seq: kbSeqRef.current++,
        timestamp: Date.now(),
        steering: steerVal,
        throttle,
        brake,
        handbrake,
        boost,
        reset,
      };
      socket.emit('player:input', input);
    }, 30);

    return () => clearInterval(timer);
  }, [localKeyboardPlayerId, view]);

  // Actions
  const handleCreateRace = () => {
    soundEngine.unlock();
    soundEngine.playClick();
    const socket = getSocket();
    socket.emit('room:create', { mode: 'quick_race', asDisplay: true }, (res: CreateRoomResponse) => {
      if (res.ok && res.room && res.roomCode) {
        setRoom(res.room);
        setLocalKeyboardPlayerId(null);
        window.history.replaceState(null, '', `/lobby/${res.roomCode}`);
        setView('lobby');
      } else {
        showToast(res.error || 'Could not create room.');
      }
    });
  };

  const handleStartTimeTrial = () => {
    soundEngine.unlock();
    soundEngine.playClick();
    const socket = getSocket();
    socket.emit(
      'room:create',
      { mode: 'time_trial', laps: 3, asDisplay: false, playerName: 'Host Driver' },
      (res: CreateRoomResponse) => {
        if (res.ok && res.room && res.roomCode && res.playerId) {
          setRoom(res.room);
          setPlayerId(res.playerId);
          setLocalKeyboardPlayerId(res.playerId);
          setCameraMode('leader');
          window.history.replaceState(null, '', `/lobby/${res.roomCode}`);
          socket.emit('race:start', res.roomCode);
          setView('race');
        } else {
          showToast(res.error || 'Could not start Time Trial.');
        }
      }
    );
  };

  const handleAddLocalKeyboardDriver = () => {
    if (!room || localKeyboardPlayerId) return;
    soundEngine.unlock();
    soundEngine.playClick();
    const socket = getSocket();
    socket.emit(
      'room:join',
      { roomCode: room.code, name: 'Laptop Driver', carId: 'stratos-rs' },
      (res: JoinRoomResponse) => {
        if (res.ok && res.playerId) {
          setLocalKeyboardPlayerId(res.playerId);
          socket.emit('player:update', { isReady: true });
          showToast('Joined with keyboard! Use WASD / Arrows to drive.');
        } else {
          showToast(res.error || 'Could not join room.');
        }
      }
    );
  };

  const handleStartRace = () => {
    if (!room) return;
    soundEngine.unlock();
    soundEngine.playClick();
    getSocket().emit('race:start', room.code, (res: { ok: boolean; error?: string }) => {
      if (!res.ok) showToast(res.error || 'Could not start race.');
    });
  };

  const handleUpdateSettings = (settings: UpdateSettingsPayload) => {
    if (!room) return;
    getSocket().emit('room:update-settings', { roomCode: room.code, settings });
  };

  const handleReturnLobby = () => {
    if (!room) return;
    soundEngine.updateTelemetry({ active: false, rpm: 0, throttle: 0, speedKmh: 0, slipRatio: 0, gear: 1, collisionIntensity: 0 });
    getSocket().emit('race:return-lobby', room.code);
  };

  const handleLeaveToHome = () => {
    soundEngine.updateTelemetry({ active: false, rpm: 0, throttle: 0, speedKmh: 0, slipRatio: 0, gear: 1, collisionIntensity: 0 });
    if (localKeyboardPlayerId || playerId) {
      getSocket().emit('player:leave');
    }
    setRoom(null);
    setSnapshot(null);
    setPlayerId(null);
    setLocalKeyboardPlayerId(null);
    setLabels([]);
    window.history.replaceState(null, '', '/');
    setView('home');
  };

  const handleToggleMute = () => {
    soundEngine.unlock();
    const next = !muted;
    setMuted(next);
    soundEngine.setMuted(next);
  };

  const handleVolumeChange = (v: number) => {
    soundEngine.unlock();
    setVolume(v);
    soundEngine.setVolume(v);
  };

  // Dedicated mobile views (no 3D canvas loaded)
  if (view === 'join') {
    return (
      <MobileJoin
        initialRoomCode={joinCodeHint}
        onJoined={(joinedRoom, pid) => {
          setRoom(joinedRoom);
          setPlayerId(pid);
          setView('controller');
        }}
        onBack={() => {
          window.history.replaceState(null, '', '/');
          setView('home');
        }}
      />
    );
  }

  if (view === 'controller' && room && playerId) {
    return (
      <MobileController
        room={room}
        playerId={playerId}
        onLeave={handleLeaveToHome}
      />
    );
  }

  return (
    <div className="viewport-root">
      {/* Continuous 3D Shared Scene Canvas */}
      <div className="canvas-layer" ref={canvasMountRef} />

      {webglError && (
        <div className="modal-backdrop">
          <div className="modal-panel glass-strong" style={{ maxWidth: 440, textAlign: 'center' }}>
            <h2 className="display-font" style={{ fontSize: 28, color: '#ef4444' }}>GRAPHICS UNAVAILABLE</h2>
            <p style={{ fontSize: 14, color: '#cbd5e1' }}>{webglError}</p>
            <p style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Please enable hardware acceleration or open the game in a modern WebGL-capable browser (Chrome, Edge, Safari, Firefox).
            </p>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          className="glass-strong"
          style={{
            position: 'fixed',
            top: 20,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 80,
            padding: '10px 20px',
            borderRadius: 10,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          {toast}
        </div>
      )}

      {/* HOME SCREEN */}
      {view === 'home' && (
        <div className="ui-layer">
          <div className="home-overlay">
            <div className="home-header">
              <div className="brand-mark">
                <div className="brand-badge">
                  <Flag size={20} color="#fff" />
                </div>
                <div>
                  <div className="brand-title">APEX GRID</div>
                  <div className="brand-sub">Multiplayer Motorsport</div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <button className="btn btn-ghost btn-sm" onClick={() => setShowHowToPlay(true)}>
                  <HelpCircle size={16} /> How to Play
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => setShowSettings(true)}>
                  <Settings size={16} /> Settings
                </button>
              </div>
            </div>

            <div className="home-hero">
              <div className="hero-eyebrow">
                <Users size={13} /> 3–7 Players · Phone-as-Controller
              </div>
              <h1 className="hero-title">
                RACE THE <span>GRID.</span>
              </h1>
              <p className="hero-desc">
                Turn this screen into the shared trackside broadcast. Friends scan the QR code to race immediately using their phones as landscape steering wheels and pedals.
              </p>
              <div className="hero-actions">
                <button className="btn btn-primary btn-lg" onClick={handleCreateRace}>
                  <Play size={18} fill="currentColor" /> Create Race
                </button>
                <button
                  className="btn btn-secondary btn-lg"
                  onClick={() => {
                    setJoinCodeHint('');
                    window.history.replaceState(null, '', '/join');
                    setView('join');
                  }}
                >
                  <Smartphone size={18} /> Join Race
                </button>
                <button className="btn btn-ghost btn-lg" onClick={handleStartTimeTrial}>
                  <Timer size={18} /> Time Trial
                </button>
              </div>
            </div>

            <div className="home-footer">
              <div className="phone-pill glass">
                <Smartphone size={18} color="#f43f5e" />
                <span>No app required — scan QR code from any phone browser</span>
              </div>
              <span>Circuit: <strong>Solara Grand Prix</strong> · WebGL 3D</span>
            </div>
          </div>
        </div>
      )}

      {/* LOBBY SCREEN */}
      {view === 'lobby' && room && (
        <div className="ui-layer">
          <LobbyView
            room={room}
            networkInfo={networkInfo}
            onStartRace={handleStartRace}
            onUpdateSettings={handleUpdateSettings}
            onAddLocalKeyboardDriver={handleAddLocalKeyboardDriver}
            hasLocalKeyboardDriver={Boolean(localKeyboardPlayerId)}
            onLeave={handleLeaveToHome}
          />
        </div>
      )}

      {/* SHARED RACE HUD */}
      {view === 'race' && room && (
        <div className="ui-layer">
          <RaceHud
            room={room}
            snapshot={snapshot}
            labels={labels}
            cameraMode={cameraMode}
            onCycleCamera={cycleCamera}
            muted={muted}
            onToggleMute={handleToggleMute}
            onReturnLobby={handleReturnLobby}
            hasLocalKeyboardDriver={Boolean(localKeyboardPlayerId)}
          />
          {room.phase === 'finished' && (
            <ResultsModal
              results={room.results}
              onRematch={handleStartRace}
              onReturnLobby={handleReturnLobby}
            />
          )}
        </div>
      )}

      {showHowToPlay && <HowToPlayModal onClose={() => setShowHowToPlay(false)} />}
      {showSettings && (
        <SettingsModal
          quality={quality}
          onQualityChange={setQuality}
          volume={volume}
          onVolumeChange={handleVolumeChange}
          muted={muted}
          onToggleMute={handleToggleMute}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
};
