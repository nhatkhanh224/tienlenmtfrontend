import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import CardUI from './CardUI';
import { Card, Suit } from '../game-engine/card';
import { blackjackMustStand, compareBlackjackValues, getBlackjackValue, makeBlackjackDeck } from '../game-engine/blackjack';
import { authenticateSocket, socket } from '../socket';
import { useToast } from './Toast';
import './BlackjackTable.css';

interface PublicPlayer {
  id: string;
  username: string;
  isBot: boolean;
  stood: boolean;
  cardCount: number;
  cards: Array<{ value: number; suit: number } | null>;
  hand: { score: number; kind: string; label: string; strength?: number } | null;
}

interface BlackjackResult {
  userId: string;
  username: string;
  outcome: 'WIN' | 'LOSE' | 'PUSH';
  coinChange: number;
  handLabel: string;
  newBalance: number | null;
}

interface BlackjackState {
  id: string;
  hostId: string;
  dealerId: string;
  bet: number;
  status: 'WAITING' | 'PLAYING' | 'FINISHED';
  turnIndex: number;
  turnEndsAt: number | null;
  serverNow: number;
  isSettling: boolean;
  results: BlackjackResult[];
  players: PublicPlayer[];
}

interface ChatMessage { id: string; userId: string; username: string; message: string; sentAt: number; }
interface OfflinePlayer { id: string; username: string; isBot: boolean; cards: Card[]; stood: boolean; }

const BlackjackTable: React.FC = () => {
  const { roomId = 'offline' } = useParams();
  const isOffline = roomId === 'offline';
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [state, setState] = useState<BlackjackState | null>(null);
  const [userId, setUserId] = useState('offline-me');
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatDraft, setChatDraft] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [offlinePlayers, setOfflinePlayers] = useState<OfflinePlayer[]>([]);
  const [offlineDeck, setOfflineDeck] = useState<Card[]>([]);
  const [offlineTurn, setOfflineTurn] = useState(-1);
  const [offlineFinished, setOfflineFinished] = useState(false);
  const botTimer = useRef<number | null>(null);

  const startOffline = useCallback(() => {
    const deck = makeBlackjackDeck();
    const names = ['Bạn · Nhà cái', 'Bot An', 'Bot Bình', 'Bot Chi'];
    const players = names.map((username, index) => ({
      id: index === 0 ? 'offline-me' : `offline-bot-${index}`,
      username,
      isBot: index > 0,
      cards: [deck.pop()!, deck.pop()!],
      stood: false
    }));
    players.forEach(player => { player.stood = blackjackMustStand(player.cards); });
    setOfflinePlayers(players);
    setOfflineDeck(deck);
    setOfflineFinished(false);
    const firstTurn = [1, 2, 3, 0].find(index => !players[index].stood) ?? -1;
    setOfflineTurn(firstTurn);
    if (firstTurn < 0) setOfflineFinished(true);
  }, []);

  useEffect(() => {
    if (isOffline) { startOffline(); return; }
    let cancelled = false;
    const update = (next: BlackjackState) => { if (!cancelled) setState(next); };
    const cancelledRoom = (data: { reason?: string }) => {
      showToast(data.reason || 'Bàn đã bị hủy.', 'warning');
      navigate('/lobby');
    };
    const chat = (message: ChatMessage) => setMessages(current => [...current.slice(-49), message]);
    const handleError = (message: string) => showToast(message, 'warning');

    socket.on('blackjack:room', update);
    socket.on('blackjack:update', update);
    socket.on('blackjack:cancelled', cancelledRoom);
    socket.on('blackjack:chat', chat);
    socket.on('blackjack:error', handleError);

    const connect = async () => {
      try {
        const user = await authenticateSocket();
        if (cancelled) return;
        setUserId(user.userId);
        socket.timeout(8000).emit('blackjack:join', { roomId }, (error: Error | null, response: { ok: boolean; error?: string }) => {
          if (cancelled) return;
          if (error || !response?.ok) {
            showToast(response?.error || 'Không thể vào bàn Xì Dách.', 'error');
            navigate('/lobby');
          }
        });
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Phiên đăng nhập không hợp lệ.', 'error');
        navigate('/login');
      }
    };
    socket.on('connect', connect);
    if (socket.connected) void connect();
    return () => {
      cancelled = true;
      socket.off('connect', connect);
      socket.off('blackjack:room', update);
      socket.off('blackjack:update', update);
      socket.off('blackjack:cancelled', cancelledRoom);
      socket.off('blackjack:chat', chat);
      socket.off('blackjack:error', handleError);
      socket.emit('blackjack:leave', { roomId });
    };
  }, [isOffline, navigate, roomId, showToast, startOffline]);

  useEffect(() => {
    if (isOffline || !state?.turnEndsAt || state.turnIndex < 0) { setSecondsLeft(null); return; }
    const remaining = Math.max(0, state.turnEndsAt - state.serverNow);
    const started = performance.now();
    const tick = () => setSecondsLeft(Math.max(0, Math.ceil((remaining - (performance.now() - started)) / 1000)));
    tick();
    const interval = window.setInterval(tick, 250);
    return () => window.clearInterval(interval);
  }, [isOffline, state?.serverNow, state?.turnEndsAt, state?.turnIndex]);

  const advanceOffline = useCallback((players: OfflinePlayer[]) => {
    const order = [1, 2, 3, 0];
    const currentPosition = order.indexOf(offlineTurn);
    const next = order.slice(currentPosition + 1).find(index => !players[index].stood);
    if (next === undefined) { setOfflineTurn(-1); setOfflineFinished(true); }
    else setOfflineTurn(next);
  }, [offlineTurn]);

  useEffect(() => {
    if (!isOffline || offlineTurn <= 0 || offlineFinished) return;
    botTimer.current = window.setTimeout(() => {
      setOfflinePlayers(current => {
        const next = current.map(player => ({ ...player, cards: [...player.cards] }));
        const bot = next[offlineTurn];
        const hand = getBlackjackValue(bot.cards);
        if (hand.kind === 'NORMAL' && hand.score < 16 && bot.cards.length < 5) {
          const card = offlineDeck[offlineDeck.length - 1];
          if (card) {
            bot.cards.push(card);
            setOfflineDeck(deck => deck.slice(0, -1));
          }
        } else bot.stood = true;
        if (blackjackMustStand(bot.cards)) bot.stood = true;
        if (bot.stood) window.setTimeout(() => advanceOffline(next), 0);
        return next;
      });
    }, 700);
    return () => { if (botTimer.current) window.clearTimeout(botTimer.current); };
  }, [advanceOffline, isOffline, offlineDeck, offlineFinished, offlineTurn]);

  const onlinePlayers = state?.players || [];
  const players = useMemo(() => {
    if (isOffline) return offlinePlayers.map(player => ({ ...player, cardCount: player.cards.length, hand: getBlackjackValue(player.cards) }));
    return onlinePlayers.map(player => ({ ...player, cards: player.cards.map(card => card ? new Card(card.value, card.suit as Suit) : null) }));
  }, [isOffline, offlinePlayers, onlinePlayers]);
  const myIndex = players.findIndex(player => player.id === userId);
  const turnIndex = isOffline ? offlineTurn : state?.turnIndex ?? -1;
  const status = isOffline ? (offlineFinished ? 'FINISHED' : 'PLAYING') : state?.status;
  const isMyTurn = turnIndex === myIndex;
  const isHost = state?.hostId === userId;

  const orderedPlayers = useMemo(() => {
    if (myIndex < 0) return players;
    const mine = players[myIndex];
    return [mine, ...players.filter((_, index) => index !== myIndex)];
  }, [myIndex, players]);

  const draw = () => {
    if (!isMyTurn) return;
    if (!isOffline) { socket.emit('blackjack:draw', { roomId }); return; }
    setOfflinePlayers(current => {
      const next = current.map(player => ({ ...player, cards: [...player.cards] }));
      const card = offlineDeck[offlineDeck.length - 1];
      if (card) next[0].cards.push(card);
      setOfflineDeck(deck => deck.slice(0, -1));
      if (blackjackMustStand(next[0].cards)) { next[0].stood = true; window.setTimeout(() => advanceOffline(next), 0); }
      return next;
    });
  };

  const stand = () => {
    if (!isMyTurn) return;
    if (!isOffline) { socket.emit('blackjack:stand', { roomId }); return; }
    setOfflinePlayers(current => {
      const next = current.map(player => ({ ...player, cards: [...player.cards] }));
      next[0].stood = true;
      window.setTimeout(() => advanceOffline(next), 0);
      return next;
    });
  };

  const roomAction = (event: string) => socket.timeout(8000).emit(event, { roomId }, (error: Error | null, response: { ok: boolean; error?: string }) => {
    if (error || !response?.ok) showToast(response?.error || 'Máy chủ không phản hồi.', 'error');
  });

  const leave = () => {
    if (!isOffline) socket.emit('blackjack:leave', { roomId });
    navigate('/lobby');
  };

  const sendChat = (event: React.FormEvent) => {
    event.preventDefault();
    const message = chatDraft.trim();
    if (!message) return;
    socket.emit('blackjack:chat', { roomId, message });
    setChatDraft('');
  };

  return (
    <main className="blackjack-table">
      <header className="blackjack-topbar">
        <button type="button" onClick={leave}>← Sảnh</button>
        <div><b>21</b><span>Xì Dách</span></div>
        <span>{isOffline ? 'Chơi thử' : `#${roomId} · ${(state?.bet || 0).toLocaleString()} Xu`}</span>
      </header>

      {!isOffline && state?.status === 'WAITING' && (
        <section className="blackjack-waiting">
          <span className="blackjack-logo">21</span>
          <h1>Bàn Xì Dách</h1>
          <p>{players.length}/4 người · Chủ bàn làm nhà cái</p>
          <div>{players.map(player => <span key={player.id}>{player.isBot ? '🤖' : '●'} {player.username}</span>)}</div>
          {isHost ? <footer>
            {players.length < 4 && <button type="button" onClick={() => roomAction('blackjack:add_bot')}>+ Bot</button>}
            <button type="button" className="primary" disabled={players.length < 2} onClick={() => roomAction('blackjack:start')}>Bắt đầu</button>
          </footer> : <small>Đang chờ nhà cái bắt đầu…</small>}
        </section>
      )}

      <section className="blackjack-seats">
        {orderedPlayers.map((player, displayIndex) => {
          const actualIndex = players.findIndex(candidate => candidate.id === player.id);
          const isLocal = displayIndex === 0;
          const isDealer = player.id === (isOffline ? 'offline-me' : state?.dealerId);
          const hand = 'hand' in player ? player.hand : null;
          return (
            <article className={`blackjack-seat seat-${displayIndex} ${turnIndex === actualIndex ? 'is-turn' : ''} ${isLocal ? 'is-local' : ''}`} key={player.id}>
              <div className="blackjack-player-meta">
                <span>{isDealer ? '♦' : player.isBot ? '🤖' : '●'}</span>
                <div><strong>{player.username}</strong><small>{isDealer ? 'Nhà cái' : player.stood ? 'Đã dằn' : turnIndex === actualIndex ? 'Đang chọn…' : 'Người chơi'}</small></div>
                {turnIndex === actualIndex && !isOffline && secondsLeft !== null && <i>{secondsLeft}</i>}
              </div>
              <div className="blackjack-cards">
                {player.cards.map((card, cardIndex) => card
                  ? <CardUI key={cardIndex} value={card.value} suit={card.suit} />
                  : <CardUI key={cardIndex} value={3} suit={0} isHidden />)}
              </div>
              {hand && <span className={`blackjack-score score-${hand.kind.toLowerCase()}`}>{hand.label}</span>}
            </article>
          );
        })}
      </section>

      {status === 'PLAYING' && (
        <div className={`blackjack-actions ${isMyTurn ? 'is-ready' : ''}`}>
          {isMyTurn ? <><button type="button" onClick={stand}>Dằn</button><button type="button" className="primary" onClick={draw}>Rút bài</button></> : <span>Đang chờ {players[turnIndex]?.username || 'người chơi'}…</span>}
        </div>
      )}

      {status === 'FINISHED' && (
        <section className="blackjack-results">
          <h2>Kết quả</h2>
          {(isOffline ? players.slice(1).map(player => {
            const dealer = players[0];
            const comparison = compareBlackjackValues(player.cards.filter((card): card is Card => card !== null), dealer.cards.filter((card): card is Card => card !== null));
            return { userId: player.id, username: player.username, outcome: comparison > 0 ? 'WIN' : comparison < 0 ? 'LOSE' : 'PUSH', coinChange: 0, handLabel: player.hand?.label || '' };
          }) : state?.results || []).map(result => (
            <div key={result.userId}><span>{result.username}<small>{result.handLabel}</small></span><b className={result.outcome.toLowerCase()}>{isOffline ? (result.outcome === 'WIN' ? 'Thắng' : result.outcome === 'LOSE' ? 'Thua' : 'Hòa') : result.outcome === 'WIN' ? `+${result.coinChange.toLocaleString()}` : result.outcome === 'LOSE' ? result.coinChange.toLocaleString() : 'Hòa'}</b></div>
          ))}
          <button type="button" className="primary" disabled={!isOffline && !isHost} onClick={isOffline ? startOffline : () => roomAction('blackjack:start')}>{isOffline ? 'Chơi lại' : isHost ? 'Ván mới' : 'Chờ nhà cái'}</button>
        </section>
      )}

      {!isOffline && <aside className={`blackjack-chat ${chatOpen ? 'is-open' : ''}`}>
        <button type="button" className="blackjack-chat-toggle" onClick={() => setChatOpen(open => !open)}>Chat</button>
        {chatOpen && <div><header><b>Chat bàn</b><button type="button" onClick={() => setChatOpen(false)}>×</button></header><section>{messages.length === 0 ? <small>Chưa có tin nhắn</small> : messages.map(message => <p key={message.id}><b>{message.username}</b>{message.message}</p>)}</section><form onSubmit={sendChat}><input value={chatDraft} onChange={event => setChatDraft(event.target.value.slice(0, 160))} placeholder="Nhắn tin…" /><button type="submit">➤</button></form></div>}
      </aside>}
    </main>
  );
};

export default BlackjackTable;
