import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import '../index.css';
import { socket, authenticateSocket } from '../socket';
import { getBackendUrl } from '../config';
import { useToast } from './Toast';
import './LobbyModes.css';

type GameMode = 'tienlen' | 'blackjack';

interface RoomInfo {
  id: string;
  playersCount: number;
  status: 'WAITING' | 'PLAYING' | 'FINISHED';
  bet: number;
  hostName: string;
  gameMode?: GameMode;
}

const Lobby: React.FC = () => {
  const [rooms, setRooms] = useState<RoomInfo[]>([]);
  const navigate = useNavigate();
  const [username, setUsername] = useState<string>('Guest');
  const [userBalance, setUserBalance] = useState<number | null>(null);
  const [gameMode, setGameMode] = useState<GameMode>('tienlen');
  const { showToast } = useToast();

  const fetchBalance = async () => {
    try {
      const token = localStorage.getItem('token');
      if (!token) return;
      const res = await fetch(`${getBackendUrl()}/api/wallet/balance`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      if (res.ok) {
        const data = await res.json();
        setUserBalance(Number(data.balance));
      }
    } catch (err) {
      console.error('Fetch balance error:', err);
    }
  };

  useEffect(() => {
    const token = localStorage.getItem('token');
    const storedUsername = localStorage.getItem('username');

    if (!token || !storedUsername) {
      navigate('/login');
      return;
    }

    const handleRoomsUpdate = (data: RoomInfo[]) => {
      setRooms(data);
    };

    const handleError = (msg: string) => {
      showToast(msg, 'error');
    };

    socket.on('lobby:rooms', handleRoomsUpdate);
    socket.on('error', handleError);

    void authenticateSocket()
      .then((user) => {
        setUsername(user.username);
        fetchBalance();
        socket.emit('lobby:get_rooms');
      })
      .catch((error: Error) => {
        showToast(error.message, 'error');
        navigate('/login');
      });

    return () => {
      socket.off('lobby:rooms', handleRoomsUpdate);
      socket.off('error', handleError);
    };
  }, [navigate, showToast]);

  const handleLogout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('username');
    sessionStorage.removeItem('userId');
    navigate('/login');
  };

  const handleCreateRoom = () => {
    const eventName = gameMode === 'blackjack' ? 'blackjack:create' : 'room:create';
    socket.timeout(8000).emit(eventName, { bet: 1000 }, (timeoutError: Error | null, response: { ok: boolean; roomId?: string; error?: string }) => {
      if (timeoutError) {
        showToast('Máy chủ không phản hồi yêu cầu tạo bàn.', 'error');
        return;
      }
      if (response?.ok && response.roomId) {
        navigate(gameMode === 'blackjack' ? `/blackjack/${response.roomId}` : `/game/${response.roomId}`);
      } else {
        showToast(response?.error || 'Không thể tạo bàn.', 'error');
      }
    });
  };

  const handleJoinRoom = (room: RoomInfo) => {
    const mode = room.gameMode || 'tienlen';
    const eventName = mode === 'blackjack' ? 'blackjack:join' : 'room:join';
    socket.timeout(8000).emit(eventName, { roomId: room.id }, (timeoutError: Error | null, response: { ok: boolean; error?: string }) => {
      if (timeoutError) {
        showToast('Máy chủ không phản hồi yêu cầu vào bàn.', 'error');
        return;
      }
      if (response?.ok) {
        navigate(mode === 'blackjack' ? `/blackjack/${room.id}` : `/game/${room.id}`);
      } else {
        showToast(response?.error || 'Không thể vào bàn.', 'error');
      }
    });
  };

  const handlePlayOffline = () => {
    navigate(gameMode === 'blackjack' ? '/blackjack/offline' : '/game/offline');
  };

  const visibleRooms = rooms.filter(room => (room.gameMode || 'tienlen') === gameMode);

  return (
    <div style={{ padding: '20px', maxWidth: '850px', margin: '0 auto' }}>
      
      {/* Header */}
      <div className="glass-panel animate-pop-in" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '25px', padding: '20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
          <div style={{
            fontSize: '2.5rem', background: 'var(--primary-color)', borderRadius: '50%',
            width: '60px', height: '60px', display: 'flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: '0 4px 12px rgba(0,0,0,0.3)'
          }}>
            🤠
          </div>
          <div>
            <h2 style={{ color: 'var(--primary-color)', margin: 0, fontSize: '1.6rem' }}>{username}</h2>
            <div style={{ color: '#ffd700', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '5px', marginTop: '4px' }}>
              💰 {userBalance !== null ? userBalance.toLocaleString() : 'Đang tải...'} Xu
            </div>
          </div>
        </div>
        
        <div style={{ display: 'flex', gap: '10px' }}>
          <button className="btn btn-secondary" style={{ padding: '10px 20px', fontSize: '0.95rem' }} onClick={handlePlayOffline}>
            🤖 Chơi thử
          </button>
          <button className="btn" style={{ padding: '10px 20px', fontSize: '1rem', background: 'linear-gradient(45deg, #10b981, #059669)' }} onClick={handleCreateRoom}>
            ➕ TẠO BÀN MỚI
          </button>
          <button className="btn btn-secondary" style={{ padding: '10px 15px', fontSize: '0.9rem', background: '#e74c3c' }} onClick={handleLogout}>
            🚪 Đăng xuất
          </button>
        </div>
      </div>

      <section className="game-mode-switch" aria-label="Chọn chế độ chơi">
        <button type="button" className={gameMode === 'tienlen' ? 'is-active' : ''} onClick={() => setGameMode('tienlen')}>
          <span>♠</span><div><strong>Tiến Lên</strong><small>Miền Trung</small></div>
        </button>
        <button type="button" className={gameMode === 'blackjack' ? 'is-active' : ''} onClick={() => setGameMode('blackjack')}>
          <span>21</span><div><strong>Xì Dách</strong><small>Đấu nhà cái</small></div>
        </button>
      </section>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
        <h3 style={{ color: 'white', letterSpacing: '1px' }}>🌐 Bàn {gameMode === 'blackjack' ? 'Xì Dách' : 'Tiến Lên'} ({visibleRooms.length})</h3>
        <span style={{ fontSize: '0.85rem', color: '#2ed573' }}>● Đã kết nối Socket Server</span>
      </div>

      {/* Danh sách phòng */}
      {visibleRooms.length === 0 ? (
        <div className="glass-panel" style={{ padding: '40px', textAlign: 'center', color: '#ccc' }}>
          <div style={{ fontSize: '3rem', marginBottom: '10px' }}>🃏</div>
          <p style={{ fontSize: '1.1rem' }}>Chưa có bàn nào được tạo. Hãy nhấn <strong>"TẠO BÀN MỚI"</strong> để bắt đầu!</p>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: '15px' }}>
          {visibleRooms.map(room => (
            <div key={room.id} className="glass-panel" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '15px 20px', transition: 'transform 0.2s' }}>
              <div>
                <h3 style={{ fontSize: '1.4rem', marginBottom: '5px', color: 'var(--secondary-color)' }}>Bàn #{room.id}</h3>
                <p style={{ opacity: 0.8, margin: 0, fontSize: '0.9rem' }}>
                  Chủ bàn: <strong style={{ color: 'white' }}>{room.hostName}</strong> | Cược: <span style={{ color: '#ffd700', fontWeight: 'bold' }}>{room.bet.toLocaleString()} Xu</span>
                </p>
              </div>
              
              <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
                <div style={{ display: 'flex', gap: '5px' }}>
                  {[...Array(4)].map((_, i) => (
                    <div key={i} style={{
                      width: '20px', height: '20px', borderRadius: '50%',
                      background: i < room.playersCount ? 'var(--secondary-color)' : 'rgba(255,255,255,0.2)',
                      border: '1px solid rgba(255,255,255,0.3)'
                    }}></div>
                  ))}
                </div>
                
                <button 
                  className={room.status === 'WAITING' && room.playersCount < 4 ? 'btn btn-secondary' : 'btn'}
                  disabled={room.status === 'PLAYING' || room.playersCount === 4}
                  style={{ opacity: (room.status === 'PLAYING' || room.playersCount === 4) ? 0.5 : 1, width: '120px' }}
                  onClick={() => handleJoinRoom(room)}
                >
                  {room.status === 'PLAYING' ? 'Đang chơi' : room.playersCount === 4 ? 'Đã đầy' : 'VÀO BÀN'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

    </div>
  );
};

export default Lobby;
