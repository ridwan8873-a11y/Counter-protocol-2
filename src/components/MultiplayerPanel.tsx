import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Globe,
  Lock,
  LogIn,
  LogOut,
  Play,
  Plus,
  RefreshCw,
  Server,
  Shield,
  UserPlus,
  Users,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { buildDynamicIceConfig } from '../game/net/iceConfig';
import {
  fetchTurnixIceCredentials,
  getTurnixClientSnapshot,
  isCapacitorNativeRuntime,
  probeTurnBackendHealth,
  resolveBackendBaseUrl,
  type TurnixClientSnapshot,
  type TurnixHealthStatus,
} from '../game/net/turnClient';
import type {
  ActiveMultiplayerSession,
  FriendEntry,
  MultiplayerMode,
  MultiplayerRoom,
  OnlinePlayerProfile,
  RoomMember,
  RoomVisibility,
} from '../game/net/netTypes';
import {
  addFriendByCodeOrUid,
  checkPendingApkAuth,
  closeRoomAsHost,
  createMultiplayerRoom,
  handleApkAuthCallbackUrl,
  joinRoomByCode,
  joinRoomById,
  kickMemberAsHost,
  leaveRoomAsMember,
  listActivePublicRooms,
  listFriends,
  quickMatchJoinOrCreate,
  removeFriend,
  sanitizeDisplayName,
  signInMultiplayerWithGoogle,
  signOutMultiplayer,
  subscribeAuthUser,
  subscribeRoomAndMembers,
  syncOnlinePlayerProfile,
  updateMemberStatus,
  updateRoomStatusAsHost,
} from '../game/net/roomService';
import { soundManager } from '../game/SoundPackManager';
import type { Difficulty, GameMode, GameSettings, MapId, PlayerProfile } from '../game/types';

type PanelSubView = 'menu' | 'public' | 'create' | 'code' | 'friends' | 'network' | 'room';

interface MultiplayerPanelProps {
  profile: PlayerProfile;
  settings: GameSettings;
  onSettingsChange: (s: GameSettings) => void;
  defaultMode: GameMode;
  defaultMapId: MapId;
  defaultDifficulty: Difficulty;
  onLaunchMultiplayerMatch: (session: ActiveMultiplayerSession) => void;
  onBackToOffline: () => void;
}

function toMpMode(m: GameMode): MultiplayerMode {
  if (m === 'tdm' || m === 'ffa' || m === 'deathmatch' || m === 'competitive') return m;
  return 'tdm';
}

function modeBadgeLabel(m: MultiplayerMode): string {
  if (m === 'tdm') return 'TDM';
  if (m === 'ffa') return 'FFA';
  if (m === 'deathmatch') return 'DM';
  return '5V5 BOMB';
}

export const MultiplayerPanel: React.FC<MultiplayerPanelProps> = ({
  profile,
  settings,
  onSettingsChange,
  defaultMode,
  defaultMapId,
  defaultDifficulty,
  onLaunchMultiplayerMatch,
  onBackToOffline,
}) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [onlineProfile, setOnlineProfile] = useState<OnlinePlayerProfile | null>(null);
  const [subView, setSubView] = useState<PanelSubView>('menu');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Public Room Browser
  const [publicRooms, setPublicRooms] = useState<MultiplayerRoom[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [pendingPasswordRoom, setPendingPasswordRoom] = useState<MultiplayerRoom | null>(null);
  const [promptPassword, setPromptPassword] = useState('');

  // Quick Match preferences
  const [qmMode, setQmMode] = useState<MultiplayerMode>(() => toMpMode(defaultMode));
  const [qmMap, setQmMap] = useState<MapId>(defaultMapId);

  // Create Room Form
  const [roomName, setRoomName] = useState('Squad Tactical Room');
  const [visibility, setVisibility] = useState<RoomVisibility>('public');
  const [createPassword, setCreatePassword] = useState('');
  const [createMode, setCreateMode] = useState<MultiplayerMode>(() => toMpMode(defaultMode));
  const [createMap, setCreateMap] = useState<MapId>(defaultMapId);
  const [maxPlayers, setMaxPlayers] = useState(10);
  const [botCount, setBotCount] = useState(4);
  const [botDifficulty, setBotDifficulty] = useState<Difficulty>(defaultDifficulty);
  const [tickRate, setTickRate] = useState<10 | 15 | 20 | 30>(settings.networkTickRate);

  // Join by Code Form
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joinCodePassword, setJoinCodePassword] = useState('');

  // Active Room Waiting Lobby
  const [activeRoom, setActiveRoom] = useState<MultiplayerRoom | null>(null);
  const [roomMembers, setRoomMembers] = useState<RoomMember[]>([]);
  const launchedRoomRef = useRef<string | null>(null);
  const activeRoomRef = useRef<MultiplayerRoom | null>(null);
  activeRoomRef.current = activeRoom;

  // Friends List
  const [friends, setFriends] = useState<FriendEntry[]>([]);
  const [friendInput, setFriendInput] = useState('');

  // Turnix.io Dynamic ICE Status
  const [turnixHealth, setTurnixHealth] = useState<TurnixHealthStatus | null>(null);
  const [turnixSnap, setTurnixSnap] = useState<TurnixClientSnapshot>(() => getTurnixClientSnapshot());
  const [testingTurnix, setTestingTurnix] = useState(false);

  // APK deep-link OAuth return listener (com.rafkastudios.counterprotocol2://auth#id_token=...)
  useEffect(() => {
    const win = window as Window & { __cp2DeliverAuthUrl?: (url: string) => void };
    win.__cp2DeliverAuthUrl = (url: string) => {
      setBusy(true);
      setErrorMsg(null);
      void handleApkAuthCallbackUrl(url)
        .then((u) => {
          if (u) setStatusMsg('Berhasil masuk dengan akun Google di APK.');
        })
        .catch((err) => {
          setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses login Google dari browser.');
        })
        .finally(() => {
          setBusy(false);
        });
    };

    void checkPendingApkAuth().catch((err) => {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses login Google APK.');
    });

    return () => {
      delete win.__cp2DeliverAuthUrl;
    };
  }, []);

  // Auth subscription & profile sync
  useEffect(() => {
    const unsub = subscribeAuthUser(async (u) => {
      setUser(u);
      setAuthReady(true);
      if (u) {
        try {
          const synced = await syncOnlinePlayerProfile(u, profile, activeRoomRef.current?.roomId ?? null);
          setOnlineProfile(synced);
          const fList = await listFriends(u.uid);
          setFriends(fList);
        } catch (err) {
          const raw = err instanceof Error ? err.message : '';
          if (raw.includes('offline') || raw.includes('unavailable') || raw.includes('Could not reach')) {
            setErrorMsg('Koneksi ke server Firestore sedang offline/terganggu. Periksa internet lalu coba muat ulang.');
          } else {
            setErrorMsg(raw || 'Gagal menyinkronkan profil online.');
          }
        }
      } else {
        setOnlineProfile(null);
        setFriends([]);
        setActiveRoom(null);
        setRoomMembers([]);
      }
    });
    return () => unsub();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshPublicRooms = useCallback(async () => {
    setLoadingRooms(true);
    setErrorMsg(null);
    try {
      const rooms = await listActivePublicRooms();
      setPublicRooms(rooms);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat daftar room publik.');
    } finally {
      setLoadingRooms(false);
    }
  }, []);

  useEffect(() => {
    if (user && subView === 'public') {
      void refreshPublicRooms();
    }
  }, [user, subView, refreshPublicRooms]);

  // Subscribe to Active Room & Members when in waiting lobby
  useEffect(() => {
    if (!user || !activeRoom?.roomId) return;
    const roomId = activeRoom.roomId;
    let sawSelfMember = false;

    const unsub = subscribeRoomAndMembers(
      roomId,
      (nextRoom) => {
        if (!nextRoom || nextRoom.status === 'finished') {
          setActiveRoom(null);
          setRoomMembers([]);
          setSubView('menu');
          setErrorMsg('Room telah ditutup oleh Host.');
          return;
        }
        setActiveRoom(nextRoom);
      },
      (nextMembers) => {
        setRoomMembers(nextMembers);
        const me = nextMembers.find((m) => m.uid === user.uid);
        if (me) {
          sawSelfMember = true;
        } else if (sawSelfMember) {
          setActiveRoom(null);
          setRoomMembers([]);
          setSubView('menu');
          setErrorMsg('Anda dikeluarkan dari room oleh Host.');
        }
      },
      (err) => {
        setErrorMsg(err.message);
      }
    );

    return () => unsub();
  }, [user, activeRoom?.roomId]);

  // Auto-launch match for Host & Clients when room status flips to 'playing'
  useEffect(() => {
    if (!user || !activeRoom || activeRoom.status !== 'playing') return;
    if (launchedRoomRef.current === activeRoom.roomId) return;
    launchedRoomRef.current = activeRoom.roomId;
    onLaunchMultiplayerMatch({
      room: activeRoom,
      members: roomMembers,
      localUid: user.uid,
      localName: sanitizeDisplayName(user.displayName ?? onlineProfile?.displayName),
      isHost: activeRoom.hostId === user.uid,
    });
  }, [user, activeRoom, roomMembers, onlineProfile?.displayName, onLaunchMultiplayerMatch]);

  // Keep room heartbeat alive while Host sits in waiting lobby
  useEffect(() => {
    if (!user || !activeRoom || activeRoom.hostId !== user.uid || activeRoom.status !== 'waiting') return;
    const id = window.setInterval(() => {
      void updateRoomStatusAsHost(activeRoom.roomId, {}).catch(() => {});
    }, 12_000);
    return () => window.clearInterval(id);
  }, [user, activeRoom]);

  const refreshTurnixDiagnostics = useCallback(async (forceRefreshCreds = false) => {
    setTestingTurnix(true);
    try {
      const health = await probeTurnBackendHealth(settings);
      setTurnixHealth(health);
      if (user && health.ok && health.turnixConfigured) {
        await fetchTurnixIceCredentials({ settings, forceRefresh: forceRefreshCreds });
      }
      setTurnixSnap(getTurnixClientSnapshot());
    } finally {
      setTestingTurnix(false);
    }
  }, [settings, user]);

  useEffect(() => {
    if (user) {
      void probeTurnBackendHealth(settings).then((h) => {
        setTurnixHealth(h);
        if (h.ok && h.turnixConfigured) {
          void fetchTurnixIceCredentials({ settings }).then(() => {
            setTurnixSnap(getTurnixClientSnapshot());
          });
        }
      });
    }
  }, [user, settings.backendUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (user && activeRoom?.roomId) {
      void fetchTurnixIceCredentials({ roomId: activeRoom.roomId, settings }).then(() => {
        setTurnixSnap(getTurnixClientSnapshot());
      });
    }
  }, [user, activeRoom?.roomId]); // eslint-disable-line react-hooks/exhaustive-deps

  const iceSummary = useMemo(() => buildDynamicIceConfig({ settings }), [settings]);

  const isApkRuntime = useMemo(() => isCapacitorNativeRuntime(), []);
  const resolvedBackend = useMemo(
    () => resolveBackendBaseUrl(settings.backendUrl),
    [settings.backendUrl]
  );

  const handleSignIn = async () => {
    soundManager.play('ui_click');
    setBusy(true);
    setErrorMsg(null);
    try {
      const signedInUser = await signInMultiplayerWithGoogle(settings.backendUrl);
      if (signedInUser) {
        setStatusMsg('Berhasil masuk dengan akun Google.');
      } else if (isApkRuntime) {
        setStatusMsg('Browser dibuka untuk login Google. Selesaikan login lalu kembali ke Counter Protocol 2.');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal login Google. Pastikan popup diizinkan dan koneksi internet aktif.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    soundManager.play('ui_click');
    setBusy(true);
    try {
      if (activeRoom && user) {
        if (activeRoom.hostId === user.uid) {
          await closeRoomAsHost(activeRoom.roomId, activeRoom.roomCode);
        } else {
          await leaveRoomAsMember(activeRoom.roomId, user.uid);
        }
      }
      await signOutMultiplayer();
      setActiveRoom(null);
      setSubView('menu');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyText = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      setStatusMsg(`Kode: ${val}`);
    }
  };

  const handleQuickMatch = async () => {
    if (!user) return;
    soundManager.play('ui_click');
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg('Mencari room publik aktif...');
    try {
      const res = await quickMatchJoinOrCreate({
        user,
        preferredMode: qmMode,
        preferredMap: qmMap,
        botDifficulty: defaultDifficulty,
        tickRate: settings.networkTickRate,
      });
      launchedRoomRef.current = null;
      setActiveRoom(res.room);
      setSubView('room');
      setStatusMsg(res.createdNew ? 'Tidak ada room cocok — room baru dibuat sebagai Host.' : 'Terhubung ke room publik!');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Quick Match gagal.');
      setStatusMsg(null);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    soundManager.play('ui_click');
    setBusy(true);
    setErrorMsg(null);
    try {
      const room = await createMultiplayerRoom({
        user,
        roomName,
        visibility,
        password: createPassword,
        mode: createMode,
        mapId: createMap,
        maxPlayers,
        botCount: Math.min(botCount, maxPlayers - 1),
        botDifficulty,
        tickRate,
      });
      launchedRoomRef.current = null;
      setActiveRoom(room);
      setSubView('room');
      setStatusMsg(`Room ${room.roomCode} berhasil dibuat.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat room.');
    } finally {
      setBusy(false);
    }
  };

  const handleJoinPublicRoom = async (room: MultiplayerRoom, pwd = '') => {
    if (!user) return;
    if (room.passwordHash && !pwd) {
      setPendingPasswordRoom(room);
      setPromptPassword('');
      return;
    }
    soundManager.play('ui_click');
    setBusy(true);
    setErrorMsg(null);
    try {
      const joined = await joinRoomById(room.roomId, user, pwd);
      setPendingPasswordRoom(null);
      setPromptPassword('');
      launchedRoomRef.current = null;
      setActiveRoom(joined);
      setSubView('room');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal masuk ke room.');
    } finally {
      setBusy(false);
    }
  };

  const handleJoinByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    soundManager.play('ui_click');
    setBusy(true);
    setErrorMsg(null);
    try {
      const joined = await joinRoomByCode(joinCodeInput, user, joinCodePassword);
      launchedRoomRef.current = null;
      setActiveRoom(joined);
      setSubView('room');
      setJoinCodeInput('');
      setJoinCodePassword('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Kode room tidak valid atau sudah kedaluwarsa.');
    } finally {
      setBusy(false);
    }
  };

  const handleLeaveActiveRoom = async () => {
    if (!activeRoom || !user) return;
    soundManager.play('ui_click');
    setBusy(true);
    try {
      if (activeRoom.hostId === user.uid) {
        await closeRoomAsHost(activeRoom.roomId, activeRoom.roomCode);
      } else {
        await leaveRoomAsMember(activeRoom.roomId, user.uid);
      }
      setActiveRoom(null);
      setRoomMembers([]);
      setSubView('menu');
    } finally {
      setBusy(false);
    }
  };

  const handleHostStartMatch = async () => {
    if (!activeRoom || !user || activeRoom.hostId !== user.uid) return;
    soundManager.play('ui_click');
    setBusy(true);
    setErrorMsg(null);
    try {
      await updateRoomStatusAsHost(activeRoom.roomId, { status: 'playing' });
      const startedRoom: MultiplayerRoom = { ...activeRoom, status: 'playing' };
      if (launchedRoomRef.current !== startedRoom.roomId) {
        launchedRoomRef.current = startedRoom.roomId;
        onLaunchMultiplayerMatch({
          room: startedRoom,
          members: roomMembers,
          localUid: user.uid,
          localName: sanitizeDisplayName(user.displayName ?? onlineProfile?.displayName),
          isHost: true,
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memulai pertandingan.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddFriend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    soundManager.play('ui_click');
    setBusy(true);
    setErrorMsg(null);
    try {
      const added = await addFriendByCodeOrUid(user.uid, friendInput);
      setFriends((prev) => [added, ...prev.filter((f) => f.friendUid !== added.friendUid)]);
      setFriendInput('');
      setStatusMsg(`Menambahkan ${added.displayName} ke daftar teman.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menambahkan teman.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveFriend = async (friendUid: string) => {
    if (!user) return;
    try {
      await removeFriend(user.uid, friendUid);
      setFriends((prev) => prev.filter((f) => f.friendUid !== friendUid));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus teman.');
    }
  };

  const localMember = roomMembers.find((m) => m.uid === user?.uid);
  const isRoomHost = Boolean(user && activeRoom && activeRoom.hostId === user.uid);

  return (
    <div
      className="h-full overflow-y-auto cp2-scroll p-3 sm:p-5 pointer-events-auto"
      style={{ background: 'rgba(11, 14, 20, 0.94)' }}
    >
      <div className="max-w-5xl mx-auto flex flex-col gap-4">
        {/* Top Online Identity & Sub-navigation Bar */}
        <div className="p-3 sm:p-4 border border-white/12 bg-[#121722] flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 border border-[#F5B700]/60 bg-[#0B0E14] flex items-center justify-center shrink-0">
              <Globe className="w-5 h-5 text-[#F5B700]" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-mono-tech text-[#F5B700] uppercase tracking-widest">
                HYBRID P2P + TURN RELAY MULTIPLAYER
              </div>
              <div className="font-display text-xl font-extrabold text-white uppercase truncate">
                {user
                  ? `${onlineProfile?.displayName ?? sanitizeDisplayName(user.displayName)}`
                  : 'BELUM LOGIN ONLINE'}
              </div>
              {onlineProfile && (
                <div className="flex items-center gap-2 text-[10px] font-mono-tech text-slate-300 mt-0.5">
                  <span>FRIEND CODE:</span>
                  <span className="text-[#F5B700] font-bold">{onlineProfile.friendCode}</span>
                  <button
                    type="button"
                    onClick={() => void handleCopyText(onlineProfile.friendCode)}
                    className="px-1.5 py-0.5 border border-white/15 hover:border-[#F5B700] text-slate-200 cursor-pointer"
                  >
                    {copiedCode ? 'COPIED' : 'COPY'}
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {user && !activeRoom && (
              <>
                {([
                  { id: 'menu', label: 'MENU' },
                  { id: 'public', label: 'PUBLIC MATCH' },
                  { id: 'create', label: 'CREATE ROOM' },
                  { id: 'code', label: 'JOIN CODE' },
                  { id: 'friends', label: `FRIENDS (${friends.length})` },
                  { id: 'network', label: 'TURN / NET' },
                ] as { id: PanelSubView; label: string }[]).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      soundManager.play('ui_click', 0.45);
                      setErrorMsg(null);
                      setSubView(item.id);
                    }}
                    className={`px-2.5 py-1.5 text-[11px] font-display font-bold uppercase tracking-wider border cursor-pointer ${
                      subView === item.id
                        ? 'bg-[#F5B700] text-[#0B0E14] border-[#F5B700]'
                        : 'bg-[#0B0E14] text-slate-300 border-white/15 hover:border-[#F5B700]/70'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </>
            )}
            {user && (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                disabled={busy}
                className="px-2.5 py-1.5 text-[11px] font-mono-tech uppercase border border-rose-500/40 bg-[#0B0E14] text-rose-300 hover:border-rose-400 flex items-center gap-1 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            )}
            <button
              type="button"
              onClick={onBackToOffline}
              className="px-2.5 py-1.5 text-[11px] font-mono-tech uppercase border border-white/15 bg-[#0B0E14] text-slate-300 hover:text-white cursor-pointer"
            >
              Offline Play
            </button>
          </div>
        </div>

        {/* Global Alert / Status Banners */}
        {errorMsg && (
          <div className="p-3 border border-rose-500/60 bg-rose-950/40 text-rose-200 text-xs flex items-center justify-between gap-2">
            <span>{errorMsg}</span>
            <button type="button" onClick={() => setErrorMsg(null)} className="text-rose-300 hover:text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {statusMsg && (
          <div className="p-3 border border-emerald-500/45 bg-emerald-950/30 text-emerald-200 text-xs flex items-center justify-between gap-2">
            <span>{statusMsg}</span>
            <button type="button" onClick={() => setStatusMsg(null)} className="text-emerald-300 hover:text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Authentication Gate */}
        {!authReady && (
          <div className="p-8 border border-white/10 bg-[#121722] text-center text-xs font-mono-tech text-slate-300">
            Menghubungkan ke Firebase Authentication...
          </div>
        )}

        {authReady && !user && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-6 border border-[#F5B700]/45 bg-[#121722] flex flex-col justify-between gap-4">
              <div>
                <div className="text-[11px] font-mono-tech text-[#F5B700] uppercase tracking-widest">
                  ONLINE MULTIPLAYER ACCESS
                </div>
                <h2 className="font-display text-3xl font-extrabold text-white uppercase mt-1">
                  LOGIN UNTUK BERMAIN ONLINE
                </h2>
                <p className="text-xs text-slate-300 mt-2 leading-relaxed">
                  Gunakan akun Google untuk membuat Room Publik/Privat, mencari Quick Match lintas jaringan internet
                  (Wi-Fi &amp; seluler), serta bermain dengan sinkronisasi WebRTC P2P + fallback TURN Relay.
                </p>
                {isApkRuntime && (
                  <div className="mt-3 p-3 bg-[#0B0E14] border border-white/15 flex flex-col gap-1.5 text-xs">
                    <label className="flex flex-col gap-1 text-slate-300">
                      <span className="text-[10px] font-mono-tech text-[#F5B700] uppercase">
                        Backend Server URL HTTPS (Untuk Login Google &amp; Turnix APK)
                      </span>
                      <input
                        type="url"
                        value={settings.backendUrl}
                        onChange={(e) => onSettingsChange({ ...settings, backendUrl: e.target.value })}
                        placeholder={resolvedBackend.baseUrl || 'https://backend-server-anda.run.app'}
                        className="p-2 bg-[#121722] border border-white/20 text-white font-mono-tech text-xs"
                      />
                    </label>
                    <div className="text-[10px] text-slate-400">
                      Pastikan domain server backend ini sudah ditambahkan di Firebase Console &rarr; Authentication &rarr; Authorized domains.
                    </div>
                  </div>
                )}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSignIn()}
                className="py-3 px-5 bg-[#F5B700] hover:bg-[#ffc928] disabled:opacity-50 text-[#0B0E14] font-display text-xl font-extrabold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogIn className="w-5 h-5" />
                {busy ? 'MENGHUBUNGKAN...' : 'MASUK DENGAN GOOGLE'}
              </button>
            </div>

            <div className="p-5 border border-white/12 bg-[#121722] flex flex-col gap-2.5 text-xs text-slate-300">
              <div className="font-display text-lg font-bold text-white uppercase flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#F5B700]" />
                Arsitektur Hybrid Player-Hosted
              </div>
              <div className="p-2.5 bg-[#0B0E14] border border-white/10">
                <strong className="text-white">Firebase Firestore + Auth:</strong> Matchmaking, Room Browser, Kode Room
                Privat 8-karakter, signaling WebRTC terautentikasi, dan deteksi room kadaluwarsa otomatis.
              </div>
              <div className="p-2.5 bg-[#0B0E14] border border-white/10">
                <strong className="text-white">WebRTC Star Topology + TURN Fallback:</strong> Koneksi langsung P2P jika
                NAT terbuka, otomatis beralih ke TURN Relay dalam 4.5 detik jika jaringan seluler/firewall ketat.
              </div>
              <div className="p-2.5 bg-[#0B0E14] border border-white/10">
                <strong className="text-white">Otoritas Host &amp; Deteksi Disconnect:</strong> Host memvalidasi fire rate,
                damage, skor, dan status menang/kalah. Jika Host terputus, seluruh client menerima notifikasi aman.
              </div>
            </div>
          </div>
        )}

        {/* Authenticated Multiplayer Sub-Views */}
        {authReady && user && subView === 'menu' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Quick Match Primary Card */}
            <div className="md:col-span-2 p-5 border border-[#F5B700]/50 bg-[#121722] flex flex-col justify-between gap-4">
              <div>
                <div className="text-[11px] font-mono-tech text-[#F5B700] uppercase tracking-widest flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5" />
                  QUICK MATCH OTOMATIS
                </div>
                <h2 className="font-display text-3xl font-extrabold text-white uppercase mt-1">
                  CARI PERTANDINGAN PUBLIK
                </h2>
                <p className="text-xs text-slate-300 mt-1">
                  Otomatis memeriksa room publik aktif dengan slot tersedia, atau membuat room baru jika belum ada yang cocok.
                </p>

                <div className="grid grid-cols-2 gap-3 mt-4">
                  <label className="flex flex-col gap-1 text-[11px] font-mono-tech text-slate-300">
                    <span>MODE PERTANDINGAN</span>
                    <select
                      value={qmMode}
                      onChange={(e) => setQmMode(e.target.value as MultiplayerMode)}
                      className="p-2 bg-[#0B0E14] border border-white/20 text-white text-xs"
                    >
                      <option value="tdm">Team Deathmatch (TDM 30 Kills)</option>
                      <option value="ffa">Free For All (FFA 25 Kills)</option>
                      <option value="deathmatch">Deathmatch (20 Kills)</option>
                      <option value="competitive">5v5 Competitive Bomb</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] font-mono-tech text-slate-300">
                    <span>MAP PILIHAN</span>
                    <select
                      value={qmMap}
                      onChange={(e) => setQmMap(e.target.value as MapId)}
                      className="p-2 bg-[#0B0E14] border border-white/20 text-white text-xs"
                    >
                      <option value="de_sandstorm">DE_SANDSTORM</option>
                      <option value="de_fracture">DE_FRACTURE</option>
                    </select>
                  </label>
                </div>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleQuickMatch()}
                className="py-3 bg-[#F5B700] hover:bg-[#ffc928] disabled:opacity-50 text-[#0B0E14] font-display text-2xl font-extrabold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer"
              >
                <Play className="w-5 h-5" />
                {busy ? 'MENCARI ROOM...' : 'MULAI QUICK MATCH'}
              </button>
            </div>

            {/* Action Shortcuts Stack */}
            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => setSubView('public')}
                className="p-4 border border-white/15 bg-[#121722] hover:border-[#F5B700] text-left cursor-pointer"
              >
                <div className="font-display text-xl font-bold text-white uppercase flex items-center justify-between">
                  <span>PUBLIC MATCH</span>
                  <Users className="w-4 h-4 text-[#F5B700]" />
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">Lihat daftar room aktif, map, mode &amp; jumlah pemain.</div>
              </button>

              <button
                type="button"
                onClick={() => setSubView('create')}
                className="p-4 border border-white/15 bg-[#121722] hover:border-[#F5B700] text-left cursor-pointer"
              >
                <div className="font-display text-xl font-bold text-white uppercase flex items-center justify-between">
                  <span>CREATE ROOM</span>
                  <Plus className="w-4 h-4 text-[#F5B700]" />
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">Buat room publik/privat (maks 10 pemain + AI bot fill).</div>
              </button>

              <button
                type="button"
                onClick={() => setSubView('code')}
                className="p-4 border border-white/15 bg-[#121722] hover:border-[#F5B700] text-left cursor-pointer"
              >
                <div className="font-display text-xl font-bold text-white uppercase flex items-center justify-between">
                  <span>JOIN WITH CODE</span>
                  <Lock className="w-4 h-4 text-[#F5B700]" />
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">Gabung ke room privat menggunakan kode unik 8 karakter.</div>
              </button>

              <button
                type="button"
                onClick={() => setSubView('network')}
                className="p-4 border border-white/15 bg-[#121722] hover:border-[#F5B700] text-left cursor-pointer"
              >
                <div className="font-display text-xl font-bold text-white uppercase flex items-center justify-between">
                  <span>TURNIX &amp; NETWORK ({settings.networkTickRate}Hz)</span>
                  <Wifi className="w-4 h-4 text-emerald-400" />
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {turnixSnap.hasCachedCredentials
                    ? `Turnix.io Aktif (${turnixSnap.iceServerCount} ICE Servers, TTL 3600s)`
                    : turnixHealth?.turnixConfigured
                      ? 'Turnix Backend Siap (Ambil ICE saat masuk room)'
                      : iceSummary.hasTurnServer
                        ? 'TURN Manual Terkonfigurasi'
                        : 'Cek Backend Turnix / STUN Default'}
                </div>
              </button>
            </div>
          </div>
        )}

        {/* Public Match Browser */}
        {authReady && user && subView === 'public' && (
          <div className="p-4 sm:p-5 border border-white/12 bg-[#121722] flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-2xl font-extrabold text-white uppercase">PUBLIC MATCH BROWSER</h2>
                <div className="text-[11px] text-slate-400">
                  Room tidak aktif (&gt;45 detik tanpa heartbeat Host) otomatis disembunyikan &amp; dibersihkan.
                </div>
              </div>
              <button
                type="button"
                disabled={loadingRooms}
                onClick={() => void refreshPublicRooms()}
                className="px-3 py-2 border border-[#F5B700]/60 bg-[#0B0E14] text-[#F5B700] text-xs font-mono-tech uppercase flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingRooms ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>

            {pendingPasswordRoom && (
              <div className="p-3 border border-[#F5B700] bg-[#0B0E14] flex flex-col sm:flex-row sm:items-center gap-2">
                <span className="text-xs text-white">
                  Password untuk <strong>{pendingPasswordRoom.roomName}</strong>:
                </span>
                <input
                  type="password"
                  value={promptPassword}
                  onChange={(e) => setPromptPassword(e.target.value)}
                  placeholder="Masukkan password..."
                  className="flex-1 p-1.5 bg-[#121722] border border-white/20 text-xs text-white"
                />
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleJoinPublicRoom(pendingPasswordRoom, promptPassword)}
                    className="px-3 py-1.5 bg-[#F5B700] text-[#0B0E14] text-xs font-bold uppercase cursor-pointer"
                  >
                    Masuk
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingPasswordRoom(null)}
                    className="px-3 py-1.5 border border-white/15 text-slate-300 text-xs uppercase cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}

            {publicRooms.length === 0 ? (
              <div className="p-8 border border-white/10 bg-[#0B0E14] text-center flex flex-col items-center gap-3">
                <div className="text-xs text-slate-400">
                  {loadingRooms ? 'Memuat daftar room aktif...' : 'Belum ada room publik aktif saat ini.'}
                </div>
                <button
                  type="button"
                  onClick={() => setSubView('create')}
                  className="px-4 py-2 bg-[#F5B700] text-[#0B0E14] font-display text-base font-bold uppercase cursor-pointer"
                >
                  Buat Room Publik Baru
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2">
                {publicRooms.map((rm) => {
                  const full = rm.playerCount >= rm.maxPlayers;
                  return (
                    <div
                      key={rm.roomId}
                      className="p-3 border border-white/10 bg-[#0B0E14] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-display text-lg font-bold text-white uppercase truncate">
                            {rm.roomName}
                          </span>
                          <span className="px-1.5 py-0.5 bg-[#F5B700]/15 border border-[#F5B700]/45 text-[10px] font-mono-tech text-[#F5B700]">
                            {modeBadgeLabel(rm.mode)}
                          </span>
                          <span className="px-1.5 py-0.5 border border-white/15 text-[10px] font-mono-tech text-slate-300 uppercase">
                            {rm.mapId}
                          </span>
                          {rm.passwordHash && <Lock className="w-3.5 h-3.5 text-amber-400" />}
                        </div>
                        <div className="text-[11px] font-mono-tech text-slate-400 mt-1 flex flex-wrap items-center gap-3">
                          <span>HOST: {rm.hostName}</span>
                          <span>
                            PEMAIN: <strong className="text-white">{rm.playerCount}/{rm.maxPlayers}</strong> (+{rm.botCount} BOT)
                          </span>
                          <span>{rm.tickRate} Hz</span>
                          <span className={rm.status === 'playing' ? 'text-emerald-400' : 'text-sky-300'}>
                            {rm.status.toUpperCase()}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={busy || full}
                        onClick={() => void handleJoinPublicRoom(rm)}
                        className="px-4 py-2 bg-[#F5B700] hover:bg-[#ffc928] disabled:opacity-40 text-[#0B0E14] font-display text-base font-extrabold uppercase tracking-wider shrink-0 cursor-pointer"
                      >
                        {full ? 'FULL' : 'JOIN'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Create Room Form */}
        {authReady && user && subView === 'create' && (
          <form onSubmit={(e) => void handleCreateRoom(e)} className="p-5 border border-white/12 bg-[#121722] flex flex-col gap-4">
            <h2 className="font-display text-2xl font-extrabold text-white uppercase">BUAT ROOM MULTIPLAYER</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <label className="flex flex-col gap-1 text-slate-300">
                <span>Nama Room</span>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={36}
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  className="p-2.5 bg-[#0B0E14] border border-white/20 text-white"
                />
              </label>
              <label className="flex flex-col gap-1 text-slate-300">
                <span>Password Opsional (Kosongkan jika tanpa password)</span>
                <input
                  type="password"
                  value={createPassword}
                  onChange={(e) => setCreatePassword(e.target.value)}
                  placeholder="Opsional..."
                  className="p-2.5 bg-[#0B0E14] border border-white/20 text-white"
                />
              </label>

              <div className="flex flex-col gap-1 text-slate-300">
                <span>Visibilitas Room</span>
                <div className="grid grid-cols-2 gap-2">
                  {(['public', 'private'] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setVisibility(v)}
                      className={`py-2 uppercase font-bold border cursor-pointer ${
                        visibility === v
                          ? 'border-[#F5B700] bg-[#F5B700]/15 text-[#F5B700]'
                          : 'border-white/15 bg-[#0B0E14] text-slate-400'
                      }`}
                    >
                      {v === 'public' ? 'PUBLIC' : 'PRIVATE (CODE)'}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex flex-col gap-1 text-slate-300">
                <span>Mode Pertandingan</span>
                <select
                  value={createMode}
                  onChange={(e) => setCreateMode(e.target.value as MultiplayerMode)}
                  className="p-2.5 bg-[#0B0E14] border border-white/20 text-white"
                >
                  <option value="tdm">Team Deathmatch (TDM)</option>
                  <option value="ffa">Free For All (FFA)</option>
                  <option value="deathmatch">Deathmatch</option>
                  <option value="competitive">5v5 Competitive Bomb</option>
                </select>
              </label>

              <label className="flex flex-col gap-1 text-slate-300">
                <span>Map (Hanya De Sandstorm &amp; De Fracture)</span>
                <select
                  value={createMap}
                  onChange={(e) => setCreateMap(e.target.value as MapId)}
                  className="p-2.5 bg-[#0B0E14] border border-white/20 text-white"
                >
                  <option value="de_sandstorm">DE_SANDSTORM</option>
                  <option value="de_fracture">DE_FRACTURE</option>
                </select>
              </label>

              <label className="flex flex-col gap-1 text-slate-300">
                <span>Network Tick Rate (Android Optimization)</span>
                <select
                  value={tickRate}
                  onChange={(e) => {
                    const hz = Number(e.target.value) as 10 | 15 | 20 | 30;
                    setTickRate(hz);
                    onSettingsChange({ ...settings, networkTickRate: hz });
                  }}
                  className="p-2.5 bg-[#0B0E14] border border-white/20 text-white"
                >
                  <option value={10}>10 Hz (Hemat Kuota / HP Kentang)</option>
                  <option value={15}>15 Hz (Seimbang)</option>
                  <option value={20}>20 Hz (Rekomendasi)</option>
                  <option value={30}>30 Hz (Wi-Fi Responsif)</option>
                </select>
              </label>

              <label className="flex flex-col gap-1 text-slate-300">
                <div className="flex justify-between">
                  <span>Maksimal Pemain</span>
                  <span className="font-mono-tech text-[#F5B700]">{maxPlayers} Pemain</span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={10}
                  value={maxPlayers}
                  onChange={(e) => setMaxPlayers(parseInt(e.target.value, 10))}
                  className="cp2-slider"
                />
              </label>

              <label className="flex flex-col gap-1 text-slate-300">
                <div className="flex justify-between">
                  <span>Slot Bot AI Pengisi</span>
                  <span className="font-mono-tech text-[#F5B700]">{Math.min(botCount, maxPlayers - 1)} Bot</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={9}
                  value={botCount}
                  onChange={(e) => setBotCount(parseInt(e.target.value, 10))}
                  className="cp2-slider"
                />
              </label>

              <label className="flex flex-col gap-1 text-slate-300">
                <span>Kesulitan Bot AI</span>
                <select
                  value={botDifficulty}
                  onChange={(e) => setBotDifficulty(e.target.value as Difficulty)}
                  className="p-2.5 bg-[#0B0E14] border border-white/20 text-white"
                >
                  <option value="easy">Easy</option>
                  <option value="normal">Normal</option>
                  <option value="hard">Hard</option>
                  <option value="expert">Expert</option>
                </select>
              </label>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="py-3 bg-[#F5B700] hover:bg-[#ffc928] disabled:opacity-50 text-[#0B0E14] font-display text-xl font-extrabold uppercase tracking-wider cursor-pointer"
            >
              {busy ? 'MEMBUAT ROOM...' : 'BUAT ROOM SEBAGAI HOST'}
            </button>
          </form>
        )}

        {/* Join Using Code */}
        {authReady && user && subView === 'code' && (
          <form onSubmit={(e) => void handleJoinByCode(e)} className="p-5 border border-white/12 bg-[#121722] flex flex-col gap-4 max-w-lg">
            <h2 className="font-display text-2xl font-extrabold text-white uppercase">GABUNG DENGAN KODE ROOM</h2>
            <label className="flex flex-col gap-1 text-xs text-slate-300">
              <span>Kode Room Privat (6–10 Karakter)</span>
              <input
                type="text"
                required
                value={joinCodeInput}
                onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                placeholder="Contoh: K9P4X2MW"
                className="p-3 bg-[#0B0E14] border border-white/20 text-white font-mono-tech text-lg tracking-widest uppercase"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-slate-300">
              <span>Password Room (Jika diminta)</span>
              <input
                type="password"
                value={joinCodePassword}
                onChange={(e) => setJoinCodePassword(e.target.value)}
                placeholder="Kosongkan jika tanpa password"
                className="p-2.5 bg-[#0B0E14] border border-white/20 text-white"
              />
            </label>
            <button
              type="submit"
              disabled={busy}
              className="py-3 bg-[#F5B700] hover:bg-[#ffc928] disabled:opacity-50 text-[#0B0E14] font-display text-xl font-extrabold uppercase tracking-wider cursor-pointer"
            >
              {busy ? 'MENGHUBUNGKAN...' : 'GABUNG ROOM'}
            </button>
          </form>
        )}

        {/* Active Room Waiting Lobby */}
        {authReady && user && subView === 'room' && activeRoom && (
          <div className="p-5 border border-[#F5B700]/45 bg-[#121722] flex flex-col gap-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-white/10">
              <div>
                <div className="text-[10px] font-mono-tech text-[#F5B700] uppercase">
                  {activeRoom.visibility === 'private' ? 'PRIVATE ROOM' : 'PUBLIC ROOM'} · {modeBadgeLabel(activeRoom.mode)} ·{' '}
                  {activeRoom.mapId.toUpperCase()} · {activeRoom.tickRate} Hz
                </div>
                <h2 className="font-display text-3xl font-extrabold text-white uppercase">{activeRoom.roomName}</h2>
                <div className="text-xs font-mono-tech text-slate-300 mt-0.5">
                  Pemain: {roomMembers.length}/{activeRoom.maxPlayers} · Bot Pengisi: {activeRoom.botCount} ({activeRoom.botDifficulty.toUpperCase()})
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="px-3 py-2 bg-[#0B0E14] border border-[#F5B700]/50 flex items-center gap-2">
                  <div>
                    <div className="text-[9px] font-mono-tech text-slate-400 uppercase">ROOM CODE</div>
                    <div className="font-mono-tech text-base font-bold text-[#F5B700] tracking-widest">
                      {activeRoom.roomCode}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyText(activeRoom.roomCode)}
                    className="p-1.5 border border-white/15 hover:border-[#F5B700] text-slate-200 cursor-pointer"
                    title="Copy Room Code"
                  >
                    {copiedCode ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            {/* Player List (Max 10) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {roomMembers.map((m) => {
                const isSelf = m.uid === user.uid;
                return (
                  <div
                    key={m.uid}
                    className={`p-3 border flex items-center justify-between gap-2 ${
                      isSelf ? 'border-[#F5B700]/60 bg-[#F5B700]/8' : 'border-white/10 bg-[#0B0E14]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-display text-lg font-bold text-white truncate">{m.displayName}</span>
                        {m.isHost && (
                          <span className="px-1.5 py-0.5 bg-[#F5B700] text-[#0B0E14] text-[9px] font-mono-tech font-bold uppercase">
                            HOST
                          </span>
                        )}
                        <span
                          className={`px-1.5 py-0.5 text-[9px] font-mono-tech font-bold uppercase border ${
                            m.team === 'CT'
                              ? 'border-sky-400/50 text-sky-300 bg-sky-950/40'
                              : 'border-[#F5B700]/50 text-[#F5B700] bg-amber-950/30'
                          }`}
                        >
                          {m.team}
                        </span>
                      </div>
                      <div className="text-[10px] font-mono-tech text-slate-400 mt-0.5 flex items-center gap-2">
                        <span className={m.ready ? 'text-emerald-400' : 'text-slate-400'}>
                          {m.ready ? 'READY' : 'WAITING'}
                        </span>
                        <span>·</span>
                        <span>{m.connectionMode.toUpperCase()}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isSelf && activeRoom.mode !== 'ffa' && (
                        <button
                          type="button"
                          onClick={() =>
                            void updateMemberStatus(activeRoom.roomId, user.uid, {
                              team: m.team === 'CT' ? 'T' : 'CT',
                            })
                          }
                          className="px-2 py-1 border border-white/15 text-[10px] font-mono-tech text-slate-200 hover:border-[#F5B700] cursor-pointer"
                        >
                          Swap {m.team === 'CT' ? 'T' : 'CT'}
                        </button>
                      )}
                      {isRoomHost && !m.isHost && (
                        <button
                          type="button"
                          onClick={() => void kickMemberAsHost(activeRoom.roomId, m.uid, roomMembers.length)}
                          className="px-2 py-1 border border-rose-500/50 text-[10px] font-mono-tech text-rose-300 hover:bg-rose-950/50 cursor-pointer"
                        >
                          KICK
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Room Footer Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleLeaveActiveRoom()}
                className="px-4 py-2 border border-rose-500/50 bg-[#0B0E14] text-rose-300 hover:border-rose-400 text-xs font-mono-tech uppercase cursor-pointer"
              >
                {isRoomHost ? 'Tutup Room' : 'Keluar Room'}
              </button>

              <div className="flex items-center gap-2">
                {!isRoomHost && localMember && (
                  <button
                    type="button"
                    onClick={() =>
                      void updateMemberStatus(activeRoom.roomId, user.uid, { ready: !localMember.ready })
                    }
                    className={`px-5 py-2.5 font-display text-lg font-extrabold uppercase cursor-pointer border ${
                      localMember.ready
                        ? 'border-emerald-400 bg-emerald-950/40 text-emerald-300'
                        : 'border-[#F5B700] bg-[#F5B700] text-[#0B0E14]'
                    }`}
                  >
                    {localMember.ready ? 'READY ✓' : 'SIAP BERMAIN'}
                  </button>
                )}

                {isRoomHost && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleHostStartMatch()}
                    className="px-6 py-2.5 bg-[#F5B700] hover:bg-[#ffc928] disabled:opacity-50 text-[#0B0E14] font-display text-xl font-extrabold uppercase tracking-wider cursor-pointer"
                  >
                    {busy ? 'MEMULAI...' : 'MULAI PERTANDINGAN'}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Friends View */}
        {authReady && user && subView === 'friends' && (
          <div className="p-5 border border-white/12 bg-[#121722] flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-2xl font-extrabold text-white uppercase">DAFTAR TEMAN</h2>
                <div className="text-xs text-slate-400">
                  Bagikan Friend Code Anda ({onlineProfile?.friendCode ?? '...'}) agar teman bisa menambahkan Anda.
                </div>
              </div>
            </div>

            <form onSubmit={(e) => void handleAddFriend(e)} className="flex gap-2">
              <input
                type="text"
                value={friendInput}
                onChange={(e) => setFriendInput(e.target.value)}
                placeholder="Masukkan Friend Code (8 karakter) atau UID..."
                className="flex-1 p-2.5 bg-[#0B0E14] border border-white/20 text-xs text-white font-mono-tech"
              />
              <button
                type="submit"
                disabled={busy || !friendInput.trim()}
                className="px-4 py-2 bg-[#F5B700] text-[#0B0E14] font-display text-base font-extrabold uppercase flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                <UserPlus className="w-4 h-4" />
                Tambah
              </button>
            </form>

            {friends.length === 0 ? (
              <div className="p-6 border border-white/10 bg-[#0B0E14] text-center text-xs text-slate-400">
                Belum ada teman tersimpan.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {friends.map((f) => (
                  <div key={f.friendUid} className="p-3 border border-white/10 bg-[#0B0E14] flex items-center justify-between">
                    <div>
                      <div className="font-display text-lg font-bold text-white">{f.displayName}</div>
                      <div className="text-[10px] font-mono-tech text-slate-400">{f.friendUid.slice(0, 14)}...</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRemoveFriend(f.friendUid)}
                      className="px-2.5 py-1 border border-rose-500/40 text-[10px] font-mono-tech text-rose-300 uppercase cursor-pointer"
                    >
                      Hapus
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TURN Relay & Network Optimization + 8-Scenario Diagnostics */}
        {authReady && user && subView === 'network' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-5 border border-white/12 bg-[#121722] flex flex-col gap-3 text-xs">
              <h2 className="font-display text-2xl font-extrabold text-white uppercase flex items-center gap-2">
                <Server className="w-5 h-5 text-[#F5B700]" />
                Turnix.io STUN/TURN &amp; Tick Rate
              </h2>
              <p className="text-slate-400">
                Kredensial STUN/TURN Turnix.io diambil dari backend <code className="text-slate-200">/api/turn-credentials</code> dengan TTL 3600 detik dan refresh otomatis — API Token tetap aman di server.
              </p>

              <div className="p-3 bg-[#0B0E14] border border-white/10 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-tech text-[11px] text-white uppercase">STATUS TURNIX.IO</span>
                  <button
                    type="button"
                    disabled={testingTurnix}
                    onClick={() => void refreshTurnixDiagnostics(true)}
                    className="px-2.5 py-1 border border-[#F5B700]/60 text-[#F5B700] text-[10px] font-mono-tech uppercase cursor-pointer disabled:opacity-50"
                  >
                    {testingTurnix ? 'MEMERIKSA...' : 'TES & REFRESH ICE'}
                  </button>
                </div>
                <div className="font-mono-tech text-[11px] text-slate-300 space-y-0.5">
                  <div>
                    Backend API:{' '}
                    <span className={turnixHealth?.ok ? 'text-emerald-400' : 'text-amber-300'}>
                      {turnixHealth?.ok ? `TERHUBUNG (${turnixHealth.backendOrigin || 'same-origin'})` : turnixHealth?.error || 'Belum dicek'}
                    </span>
                  </div>
                  <div>
                    TURNIX_API_TOKEN:{' '}
                    <span className={turnixHealth?.turnixConfigured ? 'text-emerald-400' : 'text-rose-400'}>
                      {turnixHealth?.turnixConfigured ? 'TERKONFIGURASI DI SERVER' : 'BELUM DISET DI SERVER'}
                    </span>
                  </div>
                  <div>
                    ICE Cache (TTL 3600s):{' '}
                    <span className={turnixSnap.hasCachedCredentials ? 'text-emerald-400' : 'text-slate-400'}>
                      {turnixSnap.hasCachedCredentials && turnixSnap.expiresAtMs
                        ? `${turnixSnap.iceServerCount} server aktif (sisa ${Math.max(1, Math.round((turnixSnap.expiresAtMs - Date.now()) / 60000))} mnt)`
                        : turnixSnap.lastError || 'Menunggu permintaan room'}
                    </span>
                  </div>
                </div>
              </div>

              <label className="flex flex-col gap-1 text-slate-300">
                <span>Backend API URL HTTPS (Wajib untuk APK Android jika belum diset saat build)</span>
                <input
                  type="url"
                  value={settings.backendUrl}
                  onChange={(e) => onSettingsChange({ ...settings, backendUrl: e.target.value })}
                  placeholder="https://nama-backend-anda.run.app"
                  className="p-2 bg-[#0B0E14] border border-white/20 text-white font-mono-tech"
                />
              </label>

              <label className="flex flex-col gap-1 text-slate-300">
                <span>Network Tick Rate ({settings.networkTickRate} Hz)</span>
                <div className="grid grid-cols-4 gap-1.5">
                  {([10, 15, 20, 30] as const).map((hz) => (
                    <button
                      key={hz}
                      type="button"
                      onClick={() => onSettingsChange({ ...settings, networkTickRate: hz })}
                      className={`py-2 font-mono-tech font-bold border cursor-pointer ${
                        settings.networkTickRate === hz
                          ? 'border-[#F5B700] bg-[#F5B700]/15 text-[#F5B700]'
                          : 'border-white/15 bg-[#0B0E14] text-slate-300'
                      }`}
                    >
                      {hz} Hz
                    </button>
                  ))}
                </div>
              </label>

              <button
                type="button"
                onClick={() => onSettingsChange({ ...settings, forceTurnRelay: !settings.forceTurnRelay })}
                className={`py-2 px-3 border font-mono-tech uppercase text-left cursor-pointer ${
                  settings.forceTurnRelay
                    ? 'border-[#F5B700] bg-[#F5B700]/15 text-[#F5B700]'
                    : 'border-white/15 bg-[#0B0E14] text-slate-300'
                }`}
              >
                Force TURN Relay Mode (Uji Fallback): {settings.forceTurnRelay ? 'ON' : 'OFF'}
              </button>

              <details className="p-2.5 bg-[#0B0E14] border border-white/10">
                <summary className="cursor-pointer font-mono-tech text-[11px] text-slate-300 uppercase">
                  Cadangan TURN Manual (Opsional jika tidak memakai Turnix)
                </summary>
                <div className="mt-2 flex flex-col gap-2">
                  <input
                    type="text"
                    value={settings.turnUrl}
                    onChange={(e) => onSettingsChange({ ...settings, turnUrl: e.target.value })}
                    placeholder="turn:turn.domainanda.com:3478,turns:turn.domainanda.com:5349"
                    className="p-2 bg-[#121722] border border-white/20 text-white font-mono-tech"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={settings.turnUsername}
                      onChange={(e) => onSettingsChange({ ...settings, turnUsername: e.target.value })}
                      placeholder="TURN Username"
                      className="p-2 bg-[#121722] border border-white/20 text-white font-mono-tech"
                    />
                    <input
                      type="password"
                      value={settings.turnCredential}
                      onChange={(e) => onSettingsChange({ ...settings, turnCredential: e.target.value })}
                      placeholder="TURN Credential"
                      className="p-2 bg-[#121722] border border-white/20 text-white font-mono-tech"
                    />
                  </div>
                </div>
              </details>
            </div>

            <div className="p-5 border border-white/12 bg-[#121722] flex flex-col gap-2 text-xs">
              <h3 className="font-display text-2xl font-extrabold text-white uppercase">
                8 Skenario Uji APK 2 Perangkat
              </h3>
              <ol className="list-decimal list-inside space-y-1.5 text-slate-300 leading-relaxed">
                <li>Login Google pada 2 HP Android terpisah (jaringan Wi-Fi vs 4G/5G).</li>
                <li>Buat Room Publik (TDM/FFA) di HP 1, pastikan muncul di Public Match HP 2.</li>
                <li>Gabung room dari HP 2, verifikasi badge pemain online vs [BOT] di map.</li>
                <li>Buat Private Room dengan kode &amp; password, uji Kick member oleh Host.</li>
                <li>Uji Quick Match otomatis masuk room kosong atau buat room baru.</li>
                <li>Putuskan koneksi / tutup HP Host saat main: verifikasi modal Host Disconnected muncul di HP 2.</li>
                <li>Aktifkan Force TURN Relay (atau jaringan NAT berbeda) dan cek indikator RELAY pada HUD atas.</li>
                <li>Uji 10/15/20 Hz tick rate untuk kestabilan FPS di Android kelas bawah.</li>
              </ol>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
