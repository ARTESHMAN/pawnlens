export interface SampleGame {
  id: string;
  title: string;
  subtitle: string;
  pgn: string;
}

export const SAMPLE_GAMES: SampleGame[] = [
  {
    id: 'opera-game',
    title: 'Paul Morphy — The Opera Game (1858)',
    subtitle: 'Philidor Defense • Sacrifices, development & famous Qb8+ finish',
    pgn: `[Event "Opera Game"]
[Site "Paris FRA"]
[Date "1858.11.02"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]
[ECO "C41"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7
8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7
14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`,
  },
  {
    id: 'club-tactical',
    title: 'Sample Club Game — Blunders & Missed Tactics',
    subtitle: 'Italian Game • Great for testing Mistake, Miss, Blunder & Retry Mode',
    pgn: `[Event "Rapid Practice"]
[Site "Local Analysis"]
[Date "2026.12.20"]
[White "Alex"]
[Black "Sam"]
[WhiteElo "1180"]
[BlackElo "1210"]
[Result "1-0"]
[ECO "C50"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. Nc3 Nf6 5. d3 d6 6. Bg5 h6 7. Bh4 g5 8. Bg3
Bg4 9. h3 Bh5 10. Qe2 Nd4 11. Qd1 Nxf3+ 12. gxf3 c6 13. Qd2 Bxf3 14. Rg1 Nh5
15. h4 Qf6 16. hxg5 hxg5 17. Ne2 Nxg3 18. Nxg3 Rh2 19. Rf1 O-O-O 20. b4 Bd4
21. c3 Bb6 22. a4 a5 23. bxa5 Bxa5 24. Rb1 d5 25. exd5 cxd5 26. Bb5 d4
27. Rc1 Kb8 28. Qa2 Bxc3+ 29. Rxc3 dxc3 30. Qc4 Bd5 31. Qxc3 Qf4 32. Ne2
Qf5 33. Ng3 Qe6 34. Kd2 Rc8 35. Qb4 Qb6 36. Ne4 Bxe4 37. Qxe4 Rxf2+ 38. Rxf2
Qxf2+ 39. Qe2 Rc2+ 40. Kxc2 Qxe2+ 1-0`,
  },
  {
    id: 'fried-liver',
    title: 'Two Knights — Fried Liver Attack',
    subtitle: 'Sharp opening sacrifice & king hunt',
    pgn: `[Event "Tactical Study"]
[Site "Local Analysis"]
[Date "2026.12.24"]
[White "Student"]
[Black "Opponent"]
[WhiteElo "1350"]
[BlackElo "1320"]
[Result "1-0"]
[ECO "C57"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Nxd5 6. Nxf7 Kxf7 7. Qf3+
Ke6 8. Nc3 Nb4 9. O-O c6 10. d4 Qf6 11. Qe4 Qf5 12. Qe2 Kd7 13. Nxd5 Nxd5
14. dxe5 Kc7 15. Bxd5 cxd5 16. Rd1 Be6 17. Rd3 Rc8 18. Rf3 Qh5 19. Rc3+ 1-0`,
  },
];
