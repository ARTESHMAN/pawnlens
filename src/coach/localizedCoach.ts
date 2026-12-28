import type { MoveClassification, PlyAnalysis } from '../types/chess';
import type { Language } from '../i18n/dict';
import { formatEval } from '../analysis/metrics';
import { getRatingTier } from './types';

export interface LocalizedCoachMessage {
  headline: string;
  summary: string;
  ratingTip: string;
  threat?: string;
  betterAlternative?: string;
}

const FA_LABELS: Record<MoveClassification, string> = {
  brilliant: 'درخشان',
  great: 'عالی و حیاتی',
  best: 'بهترین حرکت',
  excellent: 'فوق‌العاده',
  good: 'خوب',
  book: 'تئوری گشایش',
  forced: 'اجباری',
  inaccuracy: 'بی‌دقتی',
  mistake: 'اشتباه',
  miss: 'از دست دادن فرصت',
  blunder: 'بلاندر (اشتباه فاحش)',
};

/**
 * Generates offline, rating-calibrated coaching commentary in English or Persian (Farsi).
 */
export function buildLocalizedCoachMessage(
  analysis: PlyAnalysis,
  lang: Language,
  playerRating: number,
): LocalizedCoachMessage {
  const tier = getRatingTier(playerRating);
  const { move, classification, winLoss, bestMoveSan, coach } = analysis;
  const evalBefore = formatEval(analysis.evalBefore.lines[0]?.score);
  const evalAfter = formatEval(analysis.evalAfter.lines[0]?.score);

  if (lang === 'en') {
    const ratingTip =
      tier === 'beginner'
        ? 'Focus tip: Before moving, quickly scan if any of your pieces or squares become undefended.'
        : tier === 'intermediate'
          ? 'Focus tip: Look at your opponent’s most forcing reply (checks, captures, threats) before committing.'
          : 'Focus tip: Compare the top two candidate lines precisely when the evaluation shifts by more than 0.5 pawns.';

    return {
      headline: coach.headline,
      summary: coach.summary,
      ratingTip,
      threat: coach.threat,
      betterAlternative: coach.bestMoveReason,
    };
  }

  // Persian (Farsi) explanations
  const sideFa = move.color === 'w' ? 'سفید' : 'سیاه';
  const labelFa = FA_LABELS[classification];
  const headline = `${move.san} — ${labelFa}`;

  let summary = '';
  if (classification === 'brilliant') {
    summary = `قربانی جسورانه و کاملاً صحیح از ${sideFa}! با وجود واگذاری ظاهری مهره، ارزیابی روی ${evalAfter} باقی می‌ماند.`;
  } else if (classification === 'great') {
    summary = `لحظه حیاتی بازی! حرکت ${move.san} تقریباً تنها گزینه خوبی بود که وضعیت را در ${evalAfter} حفظ می‌کرد.`;
  } else if (classification === 'forced') {
    summary = `این تنها حرکت قانونی موجود برای ${sideFa} در این وضعیت بود.`;
  } else if (classification === 'book') {
    summary = analysis.opening
      ? `حرکت ${move.san} مطابق تئوری شناخته‌شده گشایش (${analysis.opening.eco}: ${analysis.opening.name}) است.`
      : `حرکت ${move.san} ادامه تئوری استاندارد گشایش است.`;
  } else if (classification === 'best' || classification === 'excellent' || classification === 'good') {
    summary = `بازی مطمئن از ${sideFa}. افت شانس برد تنها ${winLoss.toFixed(1)}٪ بود (${evalBefore} → ${evalAfter}).${
      bestMoveSan && bestMoveSan !== move.san ? ` گزینه محبوب‌تر موتور ${bestMoveSan} بود.` : ''
    }`;
  } else {
    summary = `این حرکت ${winLoss.toFixed(1)}٪ از شانس برد ${sideFa} را کاهش داد (${evalBefore} → ${evalAfter}).${
      bestMoveSan && bestMoveSan !== move.san ? ` حرکت بهتر ${bestMoveSan} بود.` : ''
    }`;
    if (coach.tags.includes('Hanging Piece')) {
      summary = `این حرکت یکی از مهره‌های شما را بدون دفاع کافی رها می‌کند و ${winLoss.toFixed(1)}٪ شانس برد کم می‌شود.${
        bestMoveSan ? ` بهتر بود ${bestMoveSan} بازی کنید.` : ''
      }`;
    } else if (coach.tags.includes('Missed Mate')) {
      summary = `در این وضعیت کیش و مات اجباری وجود داشت که از دست رفت!${
        bestMoveSan ? ` شروع مات با ${bestMoveSan} بود.` : ''
      }`;
    } else if (coach.tags.includes('Allows Mate')) {
      summary = `هشدار! این حرکت به حریف اجازه کیش و مات اجباری می‌دهد.${
        bestMoveSan ? ` برای دفاع باید ${bestMoveSan} بازی می‌شد.` : ''
      }`;
    }
  }

  const ratingTip =
    tier === 'beginner'
      ? 'نکته آموزشی: قبل از هر حرکت چک کنید کدام مهره شما بدون دفاع می‌ماند یا کیش و مات تک‌حرکتی ایجاد می‌شود.'
      : tier === 'intermediate'
        ? 'نکته آموزشی: قبل از ثبت حرکت، قوی‌ترین پاسخ حریف (کیش‌ها، گرفتن‌ها و تهدیدها) را یک حرکت جلوتر محاسبه کنید.'
        : 'نکته آموزشی: در وضعیت‌های حساس، اختلاف دو حرکت کاندید برتر را از نظر دقیق‌ترین پاسخ دفاعی حریف مقایسه کنید.';

  const betterAlternative =
    bestMoveSan && bestMoveSan !== move.san
      ? `به جای ${move.san}، حرکت ${bestMoveSan} ارزیابی را در ${evalBefore} حفظ می‌کرد.`
      : undefined;

  const threat =
    ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(classification) && coach.threat
      ? `پاسخ قوی حریف را در خطوط بالای موتور بررسی کنید (${evalAfter}).`
      : undefined;

  return { headline, summary, ratingTip, threat, betterAlternative };
}
