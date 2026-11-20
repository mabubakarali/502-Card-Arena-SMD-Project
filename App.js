import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Animated, Pressable, SafeAreaView, ScrollView,
  Share, StatusBar, StyleSheet, Text, TextInput, View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { firebaseHistoryEnabled, loadFirebaseHistory, saveFirebaseResult } from './firebaseHistory';
import { SUITS, NAMES, SUIT_NAMES, C, isRed, newRound, playable, playCard, takeDraw, botMove } from './game';

const DEFAULT_ROOM_SERVER = process.env.EXPO_PUBLIC_ROOM_SERVER_URL || 'http://192.168.100.7:3210';
const BOT_NAMES = ['Mira', 'Omar', 'Zara', 'Kai', 'Nia'];

async function roomRequest(serverUrl, path, method = 'GET', body = null) {
  const base = serverUrl.trim().replace(/\/+$/, '');
  const response = await fetch(`${base}${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || `Room server returned ${response.status}.`);
  return payload;
}

function Page({ children }) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(progress, { toValue: 1, speed: 18, bounciness: 3, useNativeDriver: true }).start();
  }, [progress]);
  return <Animated.View style={{ flex: 1, opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }}>{children}</Animated.View>;
}

function Pill({ children, color = C.panel2, textColor = C.ink }) {
  return <View style={[styles.pill, { backgroundColor: color }]}><Text style={[styles.pillText, { color: textColor }]}>{children}</Text></View>;
}

function Btn({ title, onPress, secondary = false, disabled = false, loading = false, danger = false }) {
  const press = useRef(new Animated.Value(1)).current;
  const pressIn = () => Animated.spring(press, { toValue: 0.975, useNativeDriver: true, speed: 28 }).start();
  const pressOut = () => Animated.spring(press, { toValue: 1, useNativeDriver: true, speed: 25 }).start();
  return <Animated.View style={{ transform: [{ scale: press }] }}>
    <Pressable onPress={onPress} onPressIn={pressIn} onPressOut={pressOut} disabled={disabled || loading} style={[styles.btn, secondary && styles.btnSecondary, danger && styles.btnDanger, (disabled || loading) && styles.disabled]}>
      {loading ? <ActivityIndicator color={secondary ? C.lime : C.bg} /> : <Text style={[styles.btnText, secondary && styles.btnTextSecondary, danger && styles.btnTextDanger]}>{title}</Text>}
    </Pressable>
  </Animated.View>;
}

function Card({ card, selected, onPress, small = false, faceDown = false, disabled = false }) {
  const appear = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(appear, { toValue: 1, speed: 18, bounciness: 6, useNativeDriver: true }).start();
  }, [appear]);
  return <Animated.View style={{ opacity: appear, transform: [
    { translateY: appear.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) },
    { scale: appear.interpolate({ inputRange: [0, 1], outputRange: [.92, 1] }) },
  ] }}>
    <Pressable disabled={disabled || faceDown} onPress={onPress} style={[styles.card, small && styles.smallCard, selected && styles.selectedCard, faceDown && styles.backCard]}>
      {faceDown
        ? <><Text style={styles.backMark}>✦</Text><Text style={styles.backLabel}>502</Text></>
        : <><Text style={[styles.corner, isRed(card.suit) && styles.redSuit]}>{card.rank}{card.suit}</Text><Text style={[styles.cardSuit, isRed(card.suit) && styles.redSuit]}>{card.suit}</Text><Text style={[styles.cornerBottom, isRed(card.suit) && styles.redSuit]}>{card.rank}{card.suit}</Text></>}
    </Pressable>
  </Animated.View>;
}

function Field({ label, value, onChangeText, placeholder, autoCapitalize = 'words', keyboardType = 'default', maxLength }) {
  return <View style={styles.fieldWrap}><Text style={styles.fieldLabel}>{label}</Text><TextInput
    value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor="#737f8f"
    autoCapitalize={autoCapitalize} autoCorrect={false} keyboardType={keyboardType} maxLength={maxLength}
    selectionColor={C.lime} style={styles.field}
  /></View>;
}

function SeatTile({ name, cards = 0, score = 0, active = true, isTurn = false, isMe = false, connected = true, seatType }) {
  return <View style={[styles.seatTile, isTurn && styles.seatTurn, isMe && styles.seatMe, !active && styles.seatOut]}>
    <View style={[styles.avatar, isTurn && styles.avatarTurn]}><Text style={styles.avatarText}>{(name || '?').slice(0, 1).toUpperCase()}</Text><View style={[styles.onlineDot, !connected && styles.offlineDot]} /></View>
    <Text style={styles.seatName} numberOfLines={1}>{name}{isMe ? ' · YOU' : ''}</Text>
    <Text style={styles.seatCards}>{active ? `${cards} CARDS` : 'ELIMINATED'}{seatType === 'bot' ? ' · AI' : ''}</Text>
    <Text style={[styles.seatScore, score >= 400 && { color: C.gold }]}>{score} pts</Text>
  </View>;
}

function App() {
  const [screen, setScreen] = useState('home');
  const [game, setGame] = useState(null);
  const [history, setHistory] = useState([]);
  const [historySyncError, setHistorySyncError] = useState('');
  const [selected, setSelected] = useState(null);
  const [showRules, setShowRules] = useState(false);
  const [busy, setBusy] = useState(false);
  const [networkAction, setNetworkAction] = useState(false);
  const [roundNo, setRoundNo] = useState(1);
  const [lastSaved, setLastSaved] = useState('');
  const [playerName, setPlayerName] = useState('Player');
  const [aiCount, setAiCount] = useState(3);
  const [roomCode, setRoomCode] = useState('');
  const [serverUrl, setServerUrl] = useState(DEFAULT_ROOM_SERVER);
  const [roomSession, setRoomSession] = useState(null);
  const [roomView, setRoomView] = useState(null);
  const [roomError, setRoomError] = useState('');
  const [roomBusy, setRoomBusy] = useState(false);
  const [screenError, setScreenError] = useState('');
  const fade = useRef(new Animated.Value(0)).current;
  const mySeat = roomSession ? (roomView?.seat ?? roomSession.seat ?? 0) : 0;
  const online = Boolean(roomSession);

  useEffect(() => {
    let mounted = true;
    (async () => {
      let local = [];
      try { local = JSON.parse(await AsyncStorage.getItem('502-history') || '[]'); } catch { local = []; }
      if (mounted) setHistory(local);
      if (!firebaseHistoryEnabled) return;
      try {
        const remote = await loadFirebaseHistory();
        if (!mounted || !remote.length) return;
        const merged = [...remote, ...local.filter(item => !remote.some(saved => saved.id === item.id))]
          .sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 40);
        setHistory(merged);
        await AsyncStorage.setItem('502-history', JSON.stringify(merged));
      } catch (error) {
        if (mounted) setHistorySyncError(error.message);
      }
    })();
    return () => { mounted = false; };
  }, []);

  // Computer seats move locally; multiplayer rooms are advanced by the room server.
  useEffect(() => {
    if (online || game?.mode !== 'ai' || game?.phase !== 'playing' || game.seatTypes?.[game.turn] !== 'bot') {
      setBusy(false);
      return undefined;
    }
    setBusy(true);
    const timer = setTimeout(() => setGame(current => current?.phase === 'playing' ? botMove(current) : current), 650);
    return () => clearTimeout(timer);
  }, [online, game?.mode, game?.turn, game?.phase]);

  // Poll only while the multiplayer lobby or table is visible.
  useEffect(() => {
    if (!roomSession || !['lobby', 'game'].includes(screen)) return undefined;
    let mounted = true;
    const refresh = async () => {
      try {
        const snapshot = await roomRequest(roomSession.serverUrl, `/rooms/${roomSession.code}?playerId=${encodeURIComponent(roomSession.playerId)}`);
        if (!mounted) return;
        setRoomView(snapshot);
        setRoomError('');
        if (snapshot.game) {
          setGame(snapshot.game);
          setRoundNo(snapshot.roundNo);
          if (snapshot.status === 'playing' || snapshot.status === 'roundEnd') setScreen('game');
        }
      } catch (error) {
        if (mounted) setRoomError(error.message);
      }
    };
    refresh();
    const timer = setInterval(refresh, 900);
    return () => { mounted = false; clearInterval(timer); };
  }, [roomSession?.code, screen]);

  // Store each completed round on this device for the history screen.
  useEffect(() => {
    if (game?.phase !== 'roundEnd') return;
    const key = `${roomSession?.code || 'local'}-${roundNo}-${game.winner}-${game.scores.join(',')}`;
    if (lastSaved === key) return;
    const names = game.players || NAMES;
    const entry = {
      id: `${Date.now()}-${Math.random()}`, date: new Date().toISOString(), round: roundNo,
      winner: names[game.winner], players: names, scores: game.scores, deltas: game.deltas,
    };
    const next = [entry, ...history].slice(0, 40);
    setHistory(next);
    AsyncStorage.setItem('502-history', JSON.stringify(next)).catch(() => {});
    saveFirebaseResult(entry).then(() => setHistorySyncError('')).catch(error => setHistorySyncError(error.message));
    setLastSaved(key);
    fade.setValue(0);
    Animated.spring(fade, { toValue: 1, speed: 16, bounciness: 4, useNativeDriver: true }).start();
  }, [game?.phase, game?.winner, roundNo]);

  const startAi = () => {
    const count = Math.max(1, Math.min(5, aiCount));
    const names = [playerName.trim() || 'Player', ...BOT_NAMES.slice(0, count)];
    const next = newRound(Array(count + 1).fill(0), 0, Array(count + 1).fill(true), names);
    next.mode = 'ai';
    next.seatTypes = ['human', ...Array(count).fill('bot')];
    setRoomSession(null); setRoomView(null); setGame(next); setRoundNo(1); setLastSaved(''); setSelected(null); setScreenError(''); setScreen('game');
  };

  const replayAi = () => {
    setGame(current => {
      if (!current) return current;
      const champion = current.champion != null;
      const scores = champion ? Array(current.scores.length).fill(0) : current.scores;
      const active = champion ? Array(current.active.length).fill(true) : current.active;
      const first = champion ? 0 : current.winner;
      const next = newRound(scores, first, active, current.players);
      next.mode = 'ai'; next.seatTypes = current.seatTypes;
      return next;
    });
    setRoundNo(current => game?.champion != null ? 1 : current + 1);
    setLastSaved(''); setSelected(null); fade.setValue(0);
  };

  const launchRoom = async create => {
    setRoomBusy(true); setRoomError('');
    try {
      const name = playerName.trim() || 'Player';
      const payload = create
        ? await roomRequest(serverUrl, '/rooms', 'POST', { name })
        : await roomRequest(serverUrl, `/rooms/${roomCode.trim().toUpperCase()}/join`, 'POST', { name });
      const session = { serverUrl: serverUrl.trim().replace(/\/+$/, ''), code: payload.room.code, playerId: payload.playerId, seat: payload.room.seat };
      setRoomSession(session); setRoomView(payload.room); setGame(null); setLastSaved(''); setRoundNo(payload.room.roundNo || 0); setScreen('lobby'); setSelected(null);
    } catch (error) {
      setRoomError(`${error.message}\nCheck that the room server is running and the address matches the one it printed.`);
    } finally { setRoomBusy(false); }
  };

  const roomAction = async (route, body = {}) => {
    if (!roomSession) return null;
    return roomRequest(roomSession.serverUrl, `/rooms/${roomSession.code}/${route}`, 'POST', { playerId: roomSession.playerId, ...body });
  };

  const startRoom = async () => {
    setRoomBusy(true); setRoomError('');
    try {
      const snapshot = await roomAction('start');
      setRoomView(snapshot); setGame(snapshot.game); setRoundNo(snapshot.roundNo); setScreen('game');
    } catch (error) { setRoomError(error.message); }
    finally { setRoomBusy(false); }
  };

  const leaveRoom = async () => {
    try { await roomAction('leave'); } catch (_) {}
    setRoomSession(null); setRoomView(null); setGame(null); setRoomError(''); setScreen('home');
  };

  const top = game?.discard?.[game.discard.length - 1];
  const canAct = Boolean(game && game.phase === 'playing' && game.turn === mySeat && !busy && !networkAction);
  const tablePulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!canAct) { tablePulse.stopAnimation(); tablePulse.setValue(0); return undefined; }
    const pulse = Animated.loop(Animated.sequence([
      Animated.timing(tablePulse, { toValue: 1, duration: 900, useNativeDriver: true }),
      Animated.timing(tablePulse, { toValue: 0, duration: 900, useNativeDriver: true }),
    ]));
    pulse.start();
    return () => pulse.stop();
  }, [canAct, tablePulse]);
  const sendCard = async (index, suitChoice = null) => {
    if (!game || !canAct) return;
    const hand = game.hands[mySeat] || [];
    const card = hand[index];
    if (!card) return;
    if (!playable(card, top, game.chosenSuit || top.suit, game.pending)) {
      Alert.alert('That card can’t be played yet', game.pending ? 'Answer the pending effect or accept it.' : 'Match the active suit or the top card’s rank.');
      return;
    }
    if (card.rank === 'J' && !suitChoice) {
      Alert.alert('Call a suit', 'Choose the suit the next player must follow.', SUITS.map(suit => ({ text: `${suit}  ${SUIT_NAMES[suit]}`, onPress: () => sendCard(index, suit) })));
      return;
    }
    setSelected(null);
    if (online) {
      setNetworkAction(true);
      try { const snapshot = await roomAction('action', { cardId: card.id, suitChoice }); setRoomView(snapshot); setGame(snapshot.game); }
      catch (error) { setRoomError(error.message); Alert.alert('Move not accepted', error.message); }
      finally { setNetworkAction(false); }
    } else setGame(current => playCard(current, mySeat, index, suitChoice));
  };

  const draw = async () => {
    if (!canAct) return;
    setSelected(null);
    if (online) {
      setNetworkAction(true);
      try { const snapshot = await roomAction('action', { draw: true }); setRoomView(snapshot); setGame(snapshot.game); }
      catch (error) { setRoomError(error.message); Alert.alert('Move not accepted', error.message); }
      finally { setNetworkAction(false); }
    } else setGame(current => takeDraw(current, mySeat, current.pending?.amount || 1));
  };

  const advanceRound = async () => {
    if (online) {
      if (!roomView?.host) return;
      setNetworkAction(true);
      try { const snapshot = await roomAction('next'); setRoomView(snapshot); setGame(snapshot.game); setRoundNo(snapshot.roundNo); setLastSaved(''); fade.setValue(0); }
      catch (error) { setRoomError(error.message); Alert.alert('Table could not advance', error.message); }
      finally { setNetworkAction(false); }
    } else replayAi();
  };

  const home = <Page><SafeAreaView style={styles.safe}><StatusBar barStyle="light-content"/><ScrollView contentContainerStyle={styles.home}>
    <View style={styles.brandRow}><View style={styles.logo}><Text style={styles.logoText}>5</Text></View><Text style={styles.brand}>SUIT / 502</Text><Pill color="#26372f" textColor={C.lime}>CARD ARENA</Pill></View>
    <View style={styles.hero}><View style={styles.orbOne}/><View style={styles.orbTwo}/><Text style={styles.eyebrow}>THE TABLE IS YOURS</Text><Text style={styles.heroTitle}>Play the hand.{ '\n'}Own the table.</Text><Text style={styles.heroCopy}>Outplay the room. Stack the pressure. Stay below 502.</Text><View style={styles.heroFoot}><Text style={styles.heroFootMark}>♠  ♥  ♦  ♣</Text><Text style={styles.heroFootText}>FAST ROUNDS · BIG SWINGS</Text></View><View style={styles.heroCards}><View style={[styles.floatingCard, styles.floatOne]}><Text style={{ color: C.red, fontWeight: '900', fontSize: 20 }}>J♥</Text></View><View style={[styles.floatingCard, styles.floatTwo]}><Text style={{ color: C.ink, fontWeight: '900', fontSize: 20 }}>8♠</Text></View><View style={[styles.floatingCard, styles.floatThree]}><Text style={{ color: '#66803f', fontWeight: '900', fontSize: 20 }}>2♣</Text></View></View></View>
    <View style={styles.modeHeading}><Text style={styles.sectionTitle}>CHOOSE YOUR TABLE</Text><Text style={styles.muted}>Play solo or bring the whole crew.</Text></View>
    <Pressable onPress={() => { setPlayerName('Player'); setScreen('aiSetup'); }} style={({ pressed }) => [styles.modeCard, pressed && styles.modePressed]}><View style={[styles.modeIcon, { backgroundColor: '#303d2c' }]}><Text style={styles.modeEmoji}>✦</Text></View><View style={styles.modeCopy}><Text style={styles.modeTitle}>Play vs AI</Text><Text style={styles.modeCaption}>You + 1–5 clever opponents</Text></View><Text style={styles.modeArrow}>›</Text></Pressable>
    <Pressable onPress={() => { setRoomError(''); setPlayerName('Player'); setScreen('createRoom'); }} style={({ pressed }) => [styles.modeCard, pressed && styles.modePressed]}><View style={[styles.modeIcon, { backgroundColor: '#28394b' }]}><Text style={styles.modeEmoji}>＋</Text></View><View style={styles.modeCopy}><Text style={styles.modeTitle}>Create a room</Text><Text style={styles.modeCaption}>Host a private table by room code</Text></View><Text style={styles.modeArrow}>›</Text></Pressable>
    <Pressable onPress={() => { setRoomError(''); setPlayerName('Player'); setRoomCode(''); setScreen('joinRoom'); }} style={({ pressed }) => [styles.modeCard, pressed && styles.modePressed]}><View style={[styles.modeIcon, { backgroundColor: '#443442' }]}><Text style={styles.modeEmoji}>⌁</Text></View><View style={styles.modeCopy}><Text style={styles.modeTitle}>Join a room</Text><Text style={styles.modeCaption}>Enter a friend’s six-character code</Text></View><Text style={styles.modeArrow}>›</Text></Pressable>
    <View style={styles.homeLinks}><Btn title="Score history" secondary onPress={() => setScreen('history')}/><Pressable onPress={() => setShowRules(value => !value)} style={styles.rulesToggle}><Text style={styles.rulesToggleText}>{showRules ? 'Hide rules' : 'How to play'}  {showRules ? '−' : '+'}</Text></Pressable></View>
    {showRules && <View style={styles.rulesCard}><Text style={styles.sectionTitle}>THE QUICK RULES</Text><Text style={styles.ruleLine}>• Match the active suit or rank, or draw one card.</Text><Text style={styles.ruleLine}>• 2 stacks draw-two penalties; A♠ passes five.</Text><Text style={styles.ruleLine}>• 8 skips, J calls a suit, and 7♥ ends the round.</Text><Text style={styles.ruleLine}>• Leftover points add up. Reach 502 and you’re out.</Text></View>}
    <Text style={styles.foot}>NO VOICE. NO CHAT. JUST CARDS.</Text>
  </ScrollView></SafeAreaView></Page>;

  const setupHeader = title => <View style={styles.header}><Pressable onPress={() => { setScreen('home'); setRoomError(''); setScreenError(''); }}><Text style={styles.back}>‹  BACK</Text></Pressable><Text style={styles.headerTitle}>{title}</Text><View style={{ width: 42 }}/></View>;

  if (screen === 'home') return home;

  if (screen === 'aiSetup') return <Page><SafeAreaView style={styles.safe}><StatusBar barStyle="light-content"/>{setupHeader('Play vs AI')}<ScrollView contentContainerStyle={styles.setupBody}><Text style={styles.eyebrow}>SET UP YOUR TABLE</Text><Text style={styles.formTitle}>Who’s playing?</Text><Text style={styles.muted}>Choose your name and table size. Up to six seats.</Text><Field label="YOUR NAME" value={playerName} onChangeText={setPlayerName} placeholder="Enter a name" maxLength={18}/><Text style={styles.fieldLabel}>AI OPPONENTS</Text><View style={styles.countRow}>{[1,2,3,4,5].map(count => <Pressable key={count} onPress={() => setAiCount(count)} style={[styles.countButton, aiCount === count && styles.countButtonActive]}><Text style={[styles.countNumber, aiCount === count && styles.countNumberActive]}>{count}</Text><Text style={[styles.countCaption, aiCount === count && styles.countCaptionActive]}>{count === 1 ? 'BOT' : 'BOTS'}</Text></Pressable>)}</View><View style={styles.tableSummary}><Text style={styles.summaryNumber}>{aiCount + 1}</Text><View><Text style={styles.summaryTitle}>PLAYERS AT THE TABLE</Text><Text style={styles.muted}>You and {aiCount} computer {aiCount === 1 ? 'opponent' : 'opponents'}</Text></View></View>{screenError ? <Text style={styles.errorText}>{screenError}</Text> : null}<Btn title="Deal me in  →" onPress={startAi}/><Text style={styles.formFoot}>One standard deck · 7 cards each · No account needed</Text></ScrollView></SafeAreaView></Page>;

  if (screen === 'createRoom' || screen === 'joinRoom') {
    const creating = screen === 'createRoom';
    return <Page><SafeAreaView style={styles.safe}><StatusBar barStyle="light-content"/>{setupHeader(creating ? 'Create a room' : 'Join a room')}<ScrollView contentContainerStyle={styles.setupBody}><Text style={styles.eyebrow}>{creating ? 'HOST A PRIVATE TABLE' : 'YOUR FRIENDS ARE WAITING'}</Text><Text style={styles.formTitle}>{creating ? 'Make a little room.' : 'Pull up a chair.'}</Text><Text style={styles.muted}>{creating ? 'Create a room code, then share it with 1–5 players.' : 'Enter the code from the person hosting your table.'}</Text><Field label="YOUR NAME" value={playerName} onChangeText={setPlayerName} placeholder="Enter a name" maxLength={18}/>{!creating && <Field label="ROOM CODE" value={roomCode} onChangeText={value => setRoomCode(value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0,6))} placeholder="ABC123" autoCapitalize="characters" maxLength={6}/>}<Field label="ROOM SERVER ADDRESS" value={serverUrl} onChangeText={setServerUrl} placeholder="http://192.168.1.20:3210" autoCapitalize="none" keyboardType="url"/><View style={styles.infoPanel}><Text style={styles.infoIcon}>ⓘ</Text><Text style={styles.infoText}>For local rooms, start <Text style={styles.inlineCode}>npm run rooms</Text> on the host computer. Use its printed Wi-Fi address here; all phones must use the same network.</Text></View>{roomError ? <Text style={styles.errorText}>{roomError}</Text> : null}<Btn title={creating ? 'Create room  →' : 'Join table  →'} loading={roomBusy} onPress={() => launchRoom(creating)}/><Text style={styles.formFoot}>Private room · 2–6 players · Room codes are temporary</Text></ScrollView></SafeAreaView></Page>;
  }

  if (screen === 'lobby') {
    const members = roomView?.players || [];
    const isHost = roomView?.host;
    return <Page><SafeAreaView style={styles.safe}><StatusBar barStyle="light-content"/>{setupHeader('Room lobby')}<ScrollView contentContainerStyle={styles.setupBody}><Text style={styles.eyebrow}>PRIVATE TABLE · {members.length}/6 SEATS</Text><Text style={styles.formTitle}>Waiting for the crew.</Text><Text style={styles.muted}>Share this code with friends on the same room server.</Text><View style={styles.roomCodeCard}><Text style={styles.roomCodeLabel}>ROOM CODE</Text><Text selectable style={styles.roomCode}>{roomView?.code || roomSession?.code}</Text><Pressable onPress={() => Share.share({ message: `Join my 502 Card Arena room: ${roomView?.code || roomSession?.code}\nRoom server: ${roomSession?.serverUrl}` })} style={styles.shareButton}><Text style={styles.shareText}>↗  SHARE ROOM CODE</Text></Pressable></View><Text style={styles.fieldLabel}>AT THE TABLE</Text><View style={styles.lobbyPlayers}>{members.map((member, index) => <View key={`${member.name}-${index}`} style={styles.lobbyMember}><View style={styles.memberAvatar}><Text style={styles.memberInitial}>{member.name.slice(0,1).toUpperCase()}</Text></View><View style={{ flex: 1 }}><Text style={styles.memberName}>{member.name}{index === roomView?.seat ? ' · YOU' : ''}</Text><Text style={styles.memberStatus}>{member.connected ? 'CONNECTED' : 'TURNED INTO AI'}</Text></View>{index === 0 && <Pill color="#34442c" textColor={C.lime}>HOST</Pill>}</View>)}{Array.from({ length: Math.max(0, 6 - members.length) }, (_, index) => <View key={`empty-${index}`} style={styles.emptySeat}><Text style={styles.emptySeatText}>＋  OPEN SEAT</Text></View>)}</View>{roomError ? <Text style={styles.errorText}>{roomError}</Text> : null}{isHost ? <Btn title="Start the game  →" disabled={members.length < 2} loading={roomBusy} onPress={startRoom}/> : <View style={styles.waitingPanel}><ActivityIndicator color={C.lime}/><Text style={styles.waitingText}>Waiting for the host to deal…</Text></View>}<Btn title="Leave room" secondary onPress={leaveRoom}/></ScrollView></SafeAreaView></Page>;
  }

  if (screen === 'history') return <Page><SafeAreaView style={styles.safe}><StatusBar barStyle="light-content"/><View style={styles.header}><Pressable onPress={() => setScreen('home')}><Text style={styles.back}>‹  HOME</Text></Pressable><Text style={styles.headerTitle}>Past rounds</Text><Pill>{history.length} SAVED</Pill></View>{historySyncError ? <Text style={styles.errorText}>{historySyncError}</Text> : null}<ScrollView contentContainerStyle={styles.historyList}>{history.length === 0 ? <View style={styles.empty}><Text style={styles.emptyIcon}>◷</Text><Text style={styles.sectionTitle}>No rounds yet</Text><Text style={styles.muted}>Completed rounds will appear here.</Text><Btn title="Choose a table" onPress={() => setScreen('home')}/></View> : history.map(entry => { const names = entry.players || NAMES; return <View key={entry.id}><View style={styles.historyCard}><View style={styles.historyTop}><Text style={styles.historyRound}>ROUND {entry.round}</Text><Text style={styles.muted}>{new Date(entry.date).toLocaleDateString()}</Text></View><Text style={styles.historyWinner}>✦  {entry.winner} won</Text><View style={styles.scoreStrip}>{names.map((name, index) => <View key={`${name}-${index}`} style={styles.scoreCell}><Text style={styles.scoreName} numberOfLines={1}>{name}</Text><Text style={styles.scoreNum}>{entry.scores[index]}</Text></View>)}</View></View></View>; })}</ScrollView></SafeAreaView></Page>;

  if (!game) return <SafeAreaView style={styles.safe}><ActivityIndicator color={C.lime}/></SafeAreaView>;
  const names = game.players || NAMES;
  const handCounts = game.handCounts || game.hands.map(hand => hand.length);
  const opponents = names.map((name, index) => ({ name, index })).filter(seat => seat.index !== mySeat);
  const pendingLabel = game.pending?.amount ? `DRAW ${game.pending.amount}` : game.pending?.type === 'skip' ? 'SKIP' : game.pending?.type === 'jack' ? `${game.chosenSuit} CALLED` : game.chosenSuit ? `${game.chosenSuit} ACTIVE` : 'YOUR MOVE';
  const seatStatus = !game.active[mySeat] ? 'ELIMINATED' : game.turn === mySeat ? 'YOUR TURN' : online ? `WAITING · ${names[game.turn]}` : `${names[game.turn]} THINKING`;

  const table = <Page><SafeAreaView style={styles.safe}><StatusBar barStyle="light-content"/>
    <View style={styles.gameHeader}><Pressable onPress={() => online ? Alert.alert('Leave this room?', 'Your seat will be taken over by an AI opponent.', [{ text: 'Stay', style: 'cancel' }, { text: 'Leave room', style: 'destructive', onPress: leaveRoom }]) : Alert.alert('Leave this match?', 'Your current round will not be saved.', [{ text: 'Stay', style: 'cancel' }, { text: 'Leave', onPress: () => { setGame(null); setScreen('home'); } }])}><Text style={styles.back}>‹  {online ? 'ROOM' : 'EXIT'}</Text></Pressable><View style={{ alignItems: 'center' }}><Text style={styles.gameTitle}>SUIT / 502</Text><Text style={styles.roundText}>{online ? `ROOM ${roomSession.code}` : `ROUND ${roundNo}`}  ·  {game.phase === 'roundEnd' ? 'TABLE CLOSED' : 'TABLE LIVE'}</Text></View><Pressable onPress={() => setScreen('history')}><Text style={styles.historyLink}>◷</Text></Pressable></View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.opponents}>{opponents.map(({ name, index }) => <SeatTile key={`${index}-${name}`} name={name} cards={handCounts[index] || 0} score={game.scores[index] || 0} active={game.active[index]} isTurn={game.turn === index} connected={roomView?.players?.[index]?.connected ?? true} seatType={game.seatTypes?.[index]}/>)}</ScrollView>
    {online && roomError ? <View style={styles.connectionBanner}><Text style={styles.connectionText}>Connection issue · trying again</Text></View> : null}
    <View style={styles.table}>
      <Animated.View style={[
        styles.tableHalo,
        {
          opacity: tablePulse.interpolate({ inputRange: [0, 1], outputRange: [.45, .95] }),
          transform: [{ scale: tablePulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] }) }],
        },
      ]}/>
      <View style={styles.tableRing}><Text style={styles.tableCaption}>DISCARD PILE</Text><Card key={top?.id} card={top} disabled/><View style={styles.effectBox}><Text style={[styles.effect, game.pending?.amount >= 6 && { color: C.red }]}>{pendingLabel}</Text><Text style={styles.turnNote}>{game.note}</Text></View><Pressable onPress={draw} disabled={!canAct} style={[styles.drawPile, !canAct && styles.drawDisabled]}><Text style={styles.drawMark}>✦</Text><Text style={styles.drawText}>DRAW</Text><Text style={styles.drawCount}>{game.draw.length} LEFT</Text></Pressable><View style={styles.deckStackBack}/></View>
      <View style={styles.tableLegend}><View style={styles.legendDot}/><Text style={styles.legendText}>{online ? `ROOM ${roomSession.code}  ·  ${names.length} PLAYERS` : `ROUND ${roundNo}  ·  ${names.length} SEATS`}</Text><View style={styles.legendDot}/></View>
    </View>
    <View style={styles.youRow}><View><Text style={styles.yourName}>{names[mySeat]?.toUpperCase() || 'YOUR HAND'}</Text><Text style={styles.yourScore}>{game.scores[mySeat]} / 502 points</Text></View><Pill color={canAct ? '#c5f36b' : C.panel2} textColor={canAct ? C.bg : C.ink}>{networkAction ? 'SYNCING…' : seatStatus}</Pill></View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hand}>{(game.hands[mySeat] || []).map((card, index) => <Card key={card.id} card={card} selected={selected === index} onPress={() => { setSelected(index); sendCard(index); }} small disabled={!canAct}/>)}</ScrollView>
    <View style={styles.bottomBar}><Text style={styles.hint}>{game.pending?.amount ? `Play a ${game.pending.type === 'two' ? '2' : 'Ace'} to pass, or draw ${game.pending.amount}.` : game.pending?.type === 'skip' ? 'Play an 8 to pass the skip, or accept it without drawing.' : game.pending?.type === 'jack' ? `Follow ${SUIT_NAMES[game.chosenSuit]}, play a Jack, play 7♥, or draw.` : 'Play a matching suit or rank, or draw one card.'}</Text>{canAct && <Btn title={game.pending?.type === 'skip' ? 'Accept skip' : game.pending?.amount ? `Draw ${game.pending.amount}` : 'Draw one card'} secondary onPress={draw} loading={networkAction}/>}</View>
    {game.phase === 'roundEnd' && <View style={styles.modalBackdrop}>
      <Animated.View style={[styles.resultModal, {
        opacity: fade,
        transform: [
          { scale: fade.interpolate({ inputRange: [0, 1], outputRange: [.92, 1] }) },
          { translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) },
        ],
      }]}>
        <View style={styles.resultStar}><Text style={styles.resultStarText}>✦</Text></View>
        <Text style={styles.eyebrow}>{game.champion != null ? 'MATCH COMPLETE' : 'ROUND COMPLETE'}</Text>
        <Text style={styles.resultTitle}>{game.champion != null ? `${names[game.champion]} wins!` : `${names[game.winner]} takes the round`}</Text>
        <Text style={styles.muted}>{game.note}</Text>
        <View style={styles.resultScores}>{names.map((name, index) => <View key={`${name}-${index}`} style={styles.resultRow}><Text style={[styles.scoreName, !game.active[index] && { color: C.red }]}>{name}{game.active[index] ? '' : '  · OUT'}</Text><Text style={styles.resultVal}>+{game.deltas[index]}  →  {game.scores[index]}</Text></View>)}</View>
        {online ? <><Btn title={game.champion != null ? 'New match  →' : 'Next round  →'} onPress={advanceRound} loading={networkAction} disabled={!roomView?.host}/>{!roomView?.host && <Text style={styles.formFoot}>Waiting for the host to continue</Text>}</> : <Btn title={game.champion != null ? 'Play another match  →' : 'Next round  →'} onPress={game.champion != null ? () => { setAiCount(game.players.length - 1); replayAi(); } : replayAi}/>}
        <View style={{ height: 9 }}/><Btn title="Score history" secondary onPress={() => setScreen('history')}/>
      </Animated.View>
    </View>}
  </SafeAreaView></Page>;
  if (screen === 'game') return table;
  return home;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg }, home: { padding: 20, paddingTop: 14, paddingBottom: 32 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 20 }, logo: { width: 36, height: 36, borderRadius: 13, backgroundColor: C.lime, alignItems: 'center', justifyContent: 'center', shadowColor: C.lime, shadowOpacity: .25, shadowRadius: 14 }, logoText: { fontWeight: '900', fontSize: 21, color: C.bg }, brand: { color: C.ink, fontWeight: '900', fontSize: 13, letterSpacing: 1.8, flex: 1 },
  pill: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 30 }, pillText: { fontSize: 9, fontWeight: '900', letterSpacing: .8 },
  hero: { backgroundColor: '#19231f', borderRadius: 27, padding: 23, minHeight: 278, overflow: 'hidden', borderWidth: 1, borderColor: '#3b4e3b' }, orbOne: { width: 185, height: 185, borderRadius: 100, backgroundColor: 'rgba(197,243,107,.07)', position: 'absolute', right: -47, top: 52 }, orbTwo: { width: 105, height: 105, borderRadius: 60, borderWidth: 1, borderColor: 'rgba(197,243,107,.16)', position: 'absolute', right: 12, top: 91 },
  eyebrow: { fontSize: 9, color: C.lime, fontWeight: '900', letterSpacing: 2.2, marginBottom: 11 }, heroTitle: { fontSize: 37, lineHeight: 40, color: C.ink, fontWeight: '900', letterSpacing: -1.3 }, heroCopy: { marginTop: 11, color: '#b0baae', fontSize: 13, lineHeight: 19, maxWidth: 220 }, heroFoot: { position: 'absolute', left: 23, bottom: 22 }, heroFootMark: { color: C.lime, fontSize: 16, letterSpacing: 5, marginBottom: 4 }, heroFootText: { color: '#84917f', fontSize: 7, fontWeight: '900', letterSpacing: 1.3 },
  heroCards: { position: 'absolute', right: 17, bottom: 29, flexDirection: 'row' }, floatingCard: { width: 46, height: 66, borderRadius: 9, backgroundColor: '#f3f0e8', padding: 7, borderWidth: 2, borderColor: '#19231f', justifyContent: 'space-between', shadowColor: '#000', shadowOpacity: .3, shadowRadius: 8 }, floatOne: { transform: [{ rotate: '-15deg' }] }, floatTwo: { marginLeft: -18, transform: [{ rotate: '1deg' }] }, floatThree: { marginLeft: -17, transform: [{ rotate: '14deg' }] },
  modeHeading: { marginTop: 24, marginBottom: 11 }, sectionTitle: { color: C.ink, fontWeight: '900', fontSize: 14, letterSpacing: .9, marginBottom: 5 }, muted: { color: C.muted, fontSize: 12, lineHeight: 18 },
  modeCard: { minHeight: 77, borderRadius: 18, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', backgroundColor: C.panel, borderWidth: 1, borderColor: C.line, marginBottom: 9 }, modePressed: { backgroundColor: '#252e3b', borderColor: '#657849' }, modeIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginRight: 13 }, modeEmoji: { color: C.lime, fontSize: 23, fontWeight: '700' }, modeCopy: { flex: 1 }, modeTitle: { color: C.ink, fontWeight: '900', fontSize: 15 }, modeCaption: { color: C.muted, fontSize: 10, marginTop: 4 }, modeArrow: { color: C.lime, fontSize: 27, fontWeight: '300', paddingHorizontal: 5 }, homeLinks: { marginTop: 4 },
  btn: { minHeight: 52, borderRadius: 15, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, backgroundColor: C.lime, shadowColor: C.lime, shadowOpacity: .12, shadowRadius: 12 }, btnSecondary: { backgroundColor: C.panel2, borderWidth: 1, borderColor: C.line, shadowOpacity: 0 }, btnDanger: { backgroundColor: '#48262b' }, btnText: { fontSize: 14, fontWeight: '900', color: C.bg, letterSpacing: .25 }, btnTextSecondary: { color: C.ink }, btnTextDanger: { color: '#ff9ba0' }, disabled: { opacity: .45 },
  rulesToggle: { padding: 15, alignItems: 'center' }, rulesToggleText: { color: C.muted, fontSize: 12, fontWeight: '800' }, rulesCard: { padding: 17, backgroundColor: C.panel, borderRadius: 16, borderWidth: 1, borderColor: C.line }, ruleLine: { color: C.muted, fontSize: 12, lineHeight: 22 }, foot: { textAlign: 'center', color: '#626e7d', fontWeight: '800', fontSize: 8, letterSpacing: 1.4, marginTop: 18 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 19, height: 58, borderBottomWidth: 1, borderColor: C.line }, back: { color: C.lime, fontWeight: '900', fontSize: 10, letterSpacing: 1 }, headerTitle: { fontWeight: '900', fontSize: 16, color: C.ink }, setupBody: { padding: 21, paddingBottom: 32 }, formTitle: { fontSize: 29, fontWeight: '900', color: C.ink, letterSpacing: -.6, marginBottom: 6 },
  fieldWrap: { marginTop: 21, marginBottom: 4 }, fieldLabel: { color: '#abb5c0', fontWeight: '900', fontSize: 9, letterSpacing: 1.4, marginBottom: 9 }, field: { height: 53, borderRadius: 14, backgroundColor: C.panel, borderWidth: 1, borderColor: C.line, paddingHorizontal: 15, color: C.ink, fontSize: 14, fontWeight: '600' }, countRow: { flexDirection: 'row', gap: 8, marginTop: 3, marginBottom: 20 }, countButton: { flex: 1, minHeight: 62, borderRadius: 14, backgroundColor: C.panel, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' }, countButtonActive: { backgroundColor: '#2d3b2a', borderColor: C.lime }, countNumber: { color: C.ink, fontSize: 18, fontWeight: '900' }, countNumberActive: { color: C.lime }, countCaption: { color: C.muted, fontSize: 7, fontWeight: '900', marginTop: 3 }, countCaptionActive: { color: '#d1e7ae' }, tableSummary: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 15, backgroundColor: C.panel, borderRadius: 16, borderWidth: 1, borderColor: C.line, marginTop: 18, marginBottom: 20 }, summaryNumber: { color: C.lime, fontSize: 28, fontWeight: '900' }, summaryTitle: { color: C.ink, fontSize: 10, fontWeight: '900', letterSpacing: .8, marginBottom: 3 }, formFoot: { color: '#748092', fontSize: 10, textAlign: 'center', marginTop: 14, lineHeight: 16 },
  infoPanel: { flexDirection: 'row', gap: 11, padding: 14, backgroundColor: '#1d2932', borderRadius: 14, marginTop: 19, marginBottom: 20, borderWidth: 1, borderColor: '#314352' }, infoIcon: { color: C.lime, fontSize: 17 }, infoText: { flex: 1, color: '#aab7c1', fontSize: 11, lineHeight: 17 }, inlineCode: { color: C.lime, fontWeight: '800' }, errorText: { color: '#ff9ba0', fontSize: 12, lineHeight: 18, marginBottom: 13, marginTop: 10 },
  roomCodeCard: { backgroundColor: '#1d2a23', borderRadius: 20, borderWidth: 1, borderColor: '#526c40', alignItems: 'center', padding: 19, marginVertical: 22 }, roomCodeLabel: { color: '#a8ba9c', fontWeight: '900', fontSize: 9, letterSpacing: 2 }, roomCode: { color: C.lime, fontSize: 38, letterSpacing: 8, fontWeight: '900', marginVertical: 7 }, shareButton: { borderTopWidth: 1, borderColor: '#42523d', marginTop: 8, paddingTop: 13, width: '100%', alignItems: 'center' }, shareText: { color: C.ink, fontSize: 10, fontWeight: '900', letterSpacing: 1 }, lobbyPlayers: { gap: 8, marginVertical: 13 }, lobbyMember: { minHeight: 58, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, backgroundColor: C.panel, borderRadius: 14, borderWidth: 1, borderColor: C.line, gap: 11 }, memberAvatar: { width: 34, height: 34, borderRadius: 12, backgroundColor: '#30402d', alignItems: 'center', justifyContent: 'center' }, memberInitial: { color: C.lime, fontSize: 14, fontWeight: '900' }, memberName: { color: C.ink, fontSize: 12, fontWeight: '900' }, memberStatus: { color: '#87949f', fontSize: 8, letterSpacing: 1, marginTop: 3, fontWeight: '800' }, emptySeat: { height: 40, borderStyle: 'dashed', borderWidth: 1, borderColor: '#34404e', borderRadius: 12, alignItems: 'center', justifyContent: 'center' }, emptySeatText: { color: '#6f7b89', fontSize: 9, fontWeight: '800', letterSpacing: 1 }, waitingPanel: { height: 53, borderRadius: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: C.panel }, waitingText: { color: C.muted, fontSize: 12, fontWeight: '700' },
  historyList: { padding: 18, gap: 12 }, historyCard: { backgroundColor: C.panel, borderRadius: 18, padding: 16, borderWidth: 1, borderColor: C.line }, historyTop: { flexDirection: 'row', justifyContent: 'space-between' }, historyRound: { color: C.lime, fontSize: 9, fontWeight: '900', letterSpacing: 1 }, historyWinner: { fontSize: 17, fontWeight: '900', color: C.ink, marginVertical: 10 }, scoreStrip: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 10, borderTopWidth: 1, borderColor: C.line }, scoreCell: { alignItems: 'center', maxWidth: 72 }, scoreName: { color: C.muted, fontSize: 9, fontWeight: '700' }, scoreNum: { color: C.ink, fontSize: 15, fontWeight: '900', marginTop: 3 }, empty: { alignItems: 'center', gap: 12, marginTop: 100 }, emptyIcon: { fontSize: 42, color: C.lime },
  gameHeader: { height: 61, paddingHorizontal: 17, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderColor: C.line }, gameTitle: { color: C.ink, fontSize: 13, fontWeight: '900', letterSpacing: 1.6 }, roundText: { color: C.muted, fontSize: 8, fontWeight: '800', letterSpacing: .9, marginTop: 3 }, historyLink: { color: C.lime, fontSize: 23 }, opponents: { minHeight: 97, alignItems: 'center', paddingHorizontal: 10, gap: 6 }, seatTile: { width: 88, minHeight: 79, alignItems: 'center', padding: 7, borderRadius: 14, borderWidth: 1, borderColor: 'transparent' }, seatTurn: { backgroundColor: '#222d25', borderColor: '#718e4c' }, seatMe: { backgroundColor: '#252c34', borderColor: '#485361' }, seatOut: { opacity: .43 }, avatar: { width: 27, height: 27, borderRadius: 10, backgroundColor: '#2b3440', alignItems: 'center', justifyContent: 'center', marginBottom: 4 }, avatarTurn: { backgroundColor: '#3a4c2e' }, avatarText: { fontSize: 11, color: C.ink, fontWeight: '900' }, onlineDot: { position: 'absolute', right: -2, bottom: -1, width: 8, height: 8, borderRadius: 5, backgroundColor: C.lime, borderWidth: 1, borderColor: C.bg }, offlineDot: { backgroundColor: C.red }, seatName: { fontSize: 9, fontWeight: '900', color: C.ink, maxWidth: 78 }, seatCards: { fontSize: 6, fontWeight: '800', color: C.lime, marginTop: 2, letterSpacing: .4 }, seatScore: { fontSize: 8, color: C.muted, marginTop: 1 }, connectionBanner: { backgroundColor: '#462e2a', padding: 7 }, connectionText: { color: '#ffba9f', fontSize: 9, textAlign: 'center', fontWeight: '800' },
  table: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 8, minHeight: 240 }, tableHalo: { position: 'absolute', width: 298, height: 298, borderRadius: 160, borderWidth: 1, borderColor: 'rgba(197,243,107,.08)' }, tableRing: { width: 268, height: 268, maxWidth: '95%', maxHeight: '95%', borderRadius: 140, borderWidth: 1, borderColor: '#4b6440', backgroundColor: '#24342b', alignItems: 'center', justifyContent: 'center', position: 'relative', gap: 7, shadowColor: '#8eae5c', shadowOpacity: .13, shadowRadius: 30 }, tableCaption: { position: 'absolute', top: 22, color: '#9cad91', fontSize: 7, letterSpacing: 2, fontWeight: '900' }, card: { width: 67, height: 96, borderRadius: 13, backgroundColor: '#f2f0e9', borderWidth: 2, borderColor: '#fff', padding: 6, justifyContent: 'space-between', elevation: 9, shadowColor: '#000', shadowOpacity: .3, shadowRadius: 8 }, smallCard: { width: 57, height: 81, marginRight: -13, borderRadius: 11 }, selectedCard: { borderColor: C.lime, borderWidth: 3, transform: [{ translateY: -9 }, { scale: 1.03 }] }, corner: { color: '#17202b', fontWeight: '900', fontSize: 12 }, redSuit: { color: '#d54f61' }, cornerBottom: { color: '#17202b', fontWeight: '900', fontSize: 12, alignSelf: 'flex-end', transform: [{ rotate: '180deg' }] }, cardSuit: { fontSize: 32, textAlign: 'center', fontWeight: '900', color: '#17202b' }, backCard: { backgroundColor: '#33452e', borderColor: C.lime, alignItems: 'center', justifyContent: 'center' }, backMark: { color: C.lime, fontSize: 27 }, backLabel: { color: C.ink, fontSize: 8, fontWeight: '900', letterSpacing: 2 }, effectBox: { alignItems: 'center', maxWidth: 160 }, effect: { color: C.lime, fontWeight: '900', fontSize: 10, letterSpacing: 1.2 }, turnNote: { color: '#c3ceb9', fontSize: 8, textAlign: 'center', marginTop: 3, maxWidth: 155 }, drawPile: { position: 'absolute', right: 17, top: 93, width: 55, height: 77, borderRadius: 10, backgroundColor: '#33452e', borderWidth: 2, borderColor: C.lime, alignItems: 'center', justifyContent: 'center', zIndex: 2, shadowColor: C.lime, shadowOpacity: .18, shadowRadius: 10 }, drawDisabled: { opacity: .45 }, drawMark: { color: C.lime, fontSize: 19 }, drawText: { color: C.ink, fontSize: 7, fontWeight: '900', letterSpacing: .9 }, drawCount: { color: '#a8b39f', fontSize: 6, marginTop: 3 }, deckStackBack: { position: 'absolute', right: 20, top: 90, width: 55, height: 77, borderRadius: 10, borderWidth: 1, borderColor: '#526746', transform: [{ rotate: '5deg' }] }, tableLegend: { position: 'absolute', bottom: 3, flexDirection: 'row', alignItems: 'center', gap: 7 }, legendDot: { width: 4, height: 4, borderRadius: 3, backgroundColor: '#6d8751' }, legendText: { color: '#82907c', fontSize: 7, fontWeight: '900', letterSpacing: 1.2 },
  youRow: { paddingHorizontal: 17, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderColor: C.line }, yourName: { fontWeight: '900', fontSize: 12, color: C.ink, letterSpacing: .8 }, yourScore: { color: C.muted, fontSize: 9, marginTop: 2 }, hand: { paddingLeft: 17, paddingRight: 30, height: 95, alignItems: 'center' }, bottomBar: { paddingHorizontal: 17, paddingTop: 5, paddingBottom: 11, minHeight: 74, justifyContent: 'center', gap: 8 }, hint: { fontSize: 9, color: C.muted, textAlign: 'center' },
  modalBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(7,10,13,.84)', alignItems: 'center', justifyContent: 'center', padding: 18, zIndex: 8 }, resultModal: { backgroundColor: '#1b232e', borderRadius: 25, padding: 21, width: '100%', borderWidth: 1, borderColor: '#526144', shadowColor: '#a4d05e', shadowOpacity: .13, shadowRadius: 28 }, resultStar: { position: 'absolute', top: -18, right: 19, width: 42, height: 42, borderRadius: 15, backgroundColor: C.lime, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '8deg' }] }, resultStarText: { fontSize: 21, fontWeight: '900', color: C.bg }, resultTitle: { fontSize: 25, color: C.ink, fontWeight: '900', marginBottom: 7 }, resultScores: { marginVertical: 14, borderTopWidth: 1, borderColor: C.line }, resultRow: { paddingVertical: 9, borderBottomWidth: 1, borderColor: C.line, flexDirection: 'row', justifyContent: 'space-between' }, resultVal: { color: C.lime, fontSize: 10, fontWeight: '900' },
});

export default App;
