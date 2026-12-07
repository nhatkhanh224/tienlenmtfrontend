import { Card, Suit } from './card';

export type BlackjackKind = 'XI_BAN' | 'XI_DACH' | 'NGU_LINH' | 'NORMAL' | 'BUST';

export interface BlackjackValue {
  score: number;
  kind: BlackjackKind;
  label: string;
  strength: number;
}

const point = (card: Card) => card.value === 14 ? 11 : card.value === 15 ? 2 : card.value >= 11 ? 10 : card.value;

export const makeBlackjackDeck = () => {
  const deck: Card[] = [];
  for (let suit = 0; suit < 4; suit++) {
    for (let value = 3; value <= 15; value++) deck.push(new Card(value, suit as Suit));
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
};

export const getBlackjackValue = (cards: Card[]): BlackjackValue => {
  const aces = cards.filter(card => card.value === 14).length;
  let score = cards.reduce((sum, card) => sum + point(card), 0);
  let flexibleAces = aces;
  while (score > 21 && flexibleAces > 0) { score -= 10; flexibleAces--; }
  if (cards.length === 2 && aces === 2) return { score: 21, kind: 'XI_BAN', label: 'Xì Bàn', strength: 500 };
  if (cards.length === 2 && aces === 1 && cards.some(card => point(card) === 10)) return { score: 21, kind: 'XI_DACH', label: 'Xì Dách', strength: 400 };
  if (cards.length === 5 && score <= 21) return { score, kind: 'NGU_LINH', label: `Ngũ Linh ${score}`, strength: 300 + score };
  if (score > 21) return { score, kind: 'BUST', label: `Quắc ${score}`, strength: -1 };
  return { score, kind: 'NORMAL', label: `${score} điểm`, strength: 100 + score };
};

export const blackjackMustStand = (cards: Card[]) => getBlackjackValue(cards).kind !== 'NORMAL' || cards.length >= 5;

export const compareBlackjackValues = (playerCards: Card[], dealerCards: Card[]): -1 | 0 | 1 => {
  const player = getBlackjackValue(playerCards);
  const dealer = getBlackjackValue(dealerCards);
  if (player.kind === 'BUST') return -1;
  if (dealer.kind === 'BUST') return 1;
  if (player.strength === dealer.strength) return 0;
  return player.strength > dealer.strength ? 1 : -1;
};
