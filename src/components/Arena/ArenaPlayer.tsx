import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { 
  Gamepad2, ArrowLeft, Trophy, Flame, UserCheck, AlertCircle, Search, Sparkles, Play, RefreshCw, LogOut,
  ShieldAlert, AlertTriangle, Lock, BellRing, Clock, Zap, Save
} from 'lucide-react';
import { TactileButton } from '../TactileButton';
import { EcAnswerShape, EcMedalIcon, EcStreakFlame } from '../EcVectors';
import { sound } from '../../lib/audio';
import { safeStorage } from '../../lib/storage';
import { supabase } from '../../lib/supabase';
import { Quiz, QuizSession, QuizSubmission, Member } from '../../types/database';
import confetti from 'canvas-confetti';

interface ArenaPlayerProps {
  members: Member[];
  onBackToHome: () => void;
}

interface QuizAnswerEntry {
  question_id: string;
  selected_option: number | null;
  elapsed_sec: number;
}

interface SavePointData {
  sessionData: QuizSession;
  quizData: Quiz;
  currentIdx: number;
  score: number;
  streak: number;
  correctCount: number;
  answers?: QuizAnswerEntry[];
  savedAt: number;
}

export const ArenaPlayer: React.FC<ArenaPlayerProps> = ({ members, onBackToHome }) => {
  // Live Session & Leaderboard Loading State
  const [liveSession, setLiveSession] = useState<QuizSession | null>(null);
  const [isLeaderboardLoading, setIsLeaderboardLoading] = useState(false);

  // Join Form State
  const [tokenInput, setTokenInput] = useState('');
  const [selectedMember, setSelectedMember] = useState<Member | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [isJoining, setIsJoining] = useState(false);
  const [pendingSavePoint, setPendingSavePoint] = useState<SavePointData | null>(null);

  // Active Game State
  const [session, setSession] = useState<QuizSession | null>(null);
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [startTime, setStartTime] = useState(0);

  // Zero Stale Closure Refs
  const scoreRef = useRef(0);
  const correctCountRef = useRef(0);
  const streakRef = useRef(0);
  const answersRef = useRef<QuizAnswerEntry[]>([]);

  // Per-Question Timer & Interaction State
  const [timeLeft, setTimeLeft] = useState(20);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [revealedCorrectOption, setRevealedCorrectOption] = useState<number | null>(null);
  const [answerState, setAnswerState] = useState<'idle' | 'correct' | 'wrong' | 'timeout'>('idle');
  const [earnedPoints, setEarnedPoints] = useState(0);
  const [earnedBasePoints, setEarnedBasePoints] = useState(0);
  const [earnedStreakBonus, setEarnedStreakBonus] = useState(0);
  const questionStartMs = useRef(Date.now());
  const timerRef = useRef<any>(null);
  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timedOutIdxRef = useRef<number | null>(null);

  // Completed State & Leaderboard
  const [isCompleted, setIsCompleted] = useState(false);
  const [isSpectating, setIsSpectating] = useState(false);
  const [leaderboard, setLeaderboard] = useState<QuizSubmission[]>([]);
  const [myRank, setMyRank] = useState<number | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isRetryingSubmit, setIsRetryingSubmit] = useState(false);

  // ----------------------------------------------------
  // ANTI-CHEAT: 2-STRIKE TAB SWITCHING PROCTORING SHIELD
  // ----------------------------------------------------
  const [tabViolationCount, setTabViolationCount] = useState(0);
  const [showWarningModal, setShowWarningModal] = useState(false);
  const [isDisqualified, setIsDisqualified] = useState(false);
  const showWarningModalRef = useRef(false);
  const isDisqualifiedRef = useRef(false);
  const hasLeftTabRef = useRef(false);

  // Filter A21 members for selection
  const a21Members = useMemo(() => {
    return members.filter((m) => m.generation === 21 && m.status === 'active');
  }, [members]);

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    return a21Members.filter(
      (m) => m.name.toLowerCase().includes(q) || m.class_name.toLowerCase().includes(q)
    ).slice(0, 8);
  }, [a21Members, searchQuery]);

  // Clean up timers on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
    };
  }, []);

  // Fetch submissions for a session
  const fetchLeaderboardData = useCallback(async (sessionId: string) => {
    setIsLeaderboardLoading(true);
    try {
      const { data: leadData } = await supabase
        .from('quiz_submissions')
        .select('*')
        .eq('session_id', sessionId)
        .order('score', { ascending: false });

      if (leadData) {
        setLeaderboard(leadData);
        if (selectedMember) {
          const myIndex = leadData.findIndex((s) => s.member_id === selectedMember.id);
          setMyRank(myIndex !== -1 ? myIndex + 1 : null);
        }
      }
    } catch (err) {
      console.error('Failed to fetch leaderboard:', err);
    } finally {
      setIsLeaderboardLoading(false);
    }
  }, [selectedMember]);

  // Check if there is an active session running on mount
  const checkActiveSession = useCallback(async () => {
    try {
      const { data: sData } = await supabase
        .from('quiz_sessions')
        .select('*')
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (sData) {
        setLiveSession(sData);
        fetchLeaderboardData(sData.id);
      } else {
        setLiveSession(null);
      }
    } catch (e) {
      console.error('Failed to check active session:', e);
    }
  }, [fetchLeaderboardData]);

  // On initial mount, discover active session for instant leaderboard
  useEffect(() => {
    checkActiveSession();
  }, [checkActiveSession]);

  // Realtime subscription for submissions across any active session
  useEffect(() => {
    const targetSessionId = session?.id || liveSession?.id;
    if (!targetSessionId) return;

    const channel = supabase
      .channel(`realtime_arena_subs_${targetSessionId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'quiz_submissions', filter: `session_id=eq.${targetSessionId}` },
        () => {
          fetchLeaderboardData(targetSessionId);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [session?.id, liveSession?.id, fetchLeaderboardData]);

  const submitAttemptToServer = useCallback(
    async (sessionId: string, memberId: string, totalTime: number) => {
      const { data: subRes, error: subErr } = await supabase.rpc('submit_quiz_attempt', {
        p_session_id: sessionId,
        p_member_id: memberId,
        p_answers: answersRef.current,
        p_total_time_seconds: totalTime,
      });
      if (subErr) throw subErr;
      if (!subRes?.success) {
        throw new Error(subRes?.message || 'Gagal menyimpan hasil kuis ke server.');
      }
      if (typeof subRes.score === 'number') {
        setScore(subRes.score);
        scoreRef.current = subRes.score;
      }
      if (typeof subRes.correct_answers === 'number') {
        setCorrectCount(subRes.correct_answers);
        correctCountRef.current = subRes.correct_answers;
      }
    },
    []
  );

  // ----------------------------------------------------
  // ANTI-CHEAT ENGINE: VISIBILITY & DISQUALIFICATION
  // ----------------------------------------------------
  const handleDisqualify = useCallback(async () => {
    setIsDisqualified(true);
    isDisqualifiedRef.current = true;
    setShowWarningModal(false);
    showWarningModalRef.current = false;
    sound.playError();

    if (timerRef.current) clearInterval(timerRef.current);
    if (advanceTimerRef.current) {
      clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }

    // 1. Purge local save point so they cannot reload to retry
    if (session && selectedMember) {
      safeStorage.remove(`ec_arena_save_${session.id}_${selectedMember.id}`);
    }

    // 2. Submit answered questions to server RPC for authoritative frozen score
    if (session && quiz && selectedMember) {
      try {
        const totalTime = Math.round((Date.now() - startTime) / 1000);
        await submitAttemptToServer(session.id, selectedMember.id, totalTime);
      } catch (err) {
        console.error('Failed to submit disqualified score:', err);
      }
    }
  }, [session, quiz, selectedMember, startTime, submitAttemptToServer]);

  const handleTabViolation = useCallback(() => {
    sound.playWarningAlarm();

    setTabViolationCount((prev) => {
      const nextCount = prev + 1;
      if (nextCount === 1) {
        setShowWarningModal(true);
        showWarningModalRef.current = true;
      } else if (nextCount >= 2) {
        handleDisqualify();
      }
      return nextCount;
    });
  }, [handleDisqualify]);

  // Monitor visibility state while actively playing
  useEffect(() => {
    if (!session || !quiz || isCompleted || isSpectating || isDisqualified) return;

    const handleVisibilityChange = () => {
      if (document.hidden) {
        hasLeftTabRef.current = true;
      } else {
        if (hasLeftTabRef.current) {
          hasLeftTabRef.current = false;
          handleTabViolation();
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [session, quiz, isCompleted, isSpectating, isDisqualified, handleTabViolation]);

  // QUESTION TIMER ENGINE
  useEffect(() => {
    if (!session || !quiz || isCompleted || isDisqualified) return;

    const currentQ = quiz.questions[currentIdx];
    if (!currentQ) return;

    // Reset question state
    timedOutIdxRef.current = null;
    setSelectedOption(null);
    setRevealedCorrectOption(null);
    setAnswerState('idle');
    setEarnedPoints(0);
    setEarnedBasePoints(0);
    setEarnedStreakBonus(0);
    let remainingSec = currentQ.time_limit || 20;
    setTimeLeft(remainingSec);
    questionStartMs.current = Date.now();

    if (timerRef.current) clearInterval(timerRef.current);

    timerRef.current = setInterval(() => {
      if (showWarningModalRef.current || isDisqualifiedRef.current) return;
      remainingSec -= 1;
      if (remainingSec <= 0) {
        clearInterval(timerRef.current);
        setTimeLeft(0);
        handleTimeout();
        return;
      }
      if (remainingSec <= 5) {
        sound.playTick();
      }
      setTimeLeft(remainingSec);
    }, 1000);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [currentIdx, session, quiz, isCompleted, isDisqualified]);

  // Handle Timeout (time ran out)
  const handleTimeout = async () => {
    if (timedOutIdxRef.current === currentIdx || isDisqualifiedRef.current) return;
    timedOutIdxRef.current = currentIdx;
    sound.playWrong();
    setAnswerState('timeout');
    setStreak(0);
    streakRef.current = 0;

    const currentQ = quiz?.questions[currentIdx];
    if (currentQ && session) {
      answersRef.current = [
        ...answersRef.current.filter((a) => a.question_id !== currentQ.id),
        {
          question_id: currentQ.id,
          selected_option: null,
          elapsed_sec: currentQ.time_limit || 20,
        },
      ];
      try {
        const { data: checkRes } = await supabase.rpc('check_quiz_answer', {
          p_session_id: session.id,
          p_question_id: currentQ.id,
          p_selected_option: null,
        });
        if (!isDisqualifiedRef.current && checkRes?.valid && typeof checkRes.correct_option === 'number') {
          setRevealedCorrectOption(checkRes.correct_option);
        }
      } catch {
        // Reveal skipped if offline
      }
    }

    if (isDisqualifiedRef.current) return;
    if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
    advanceTimerRef.current = setTimeout(() => {
      advanceToNextQuestion(scoreRef.current, correctCountRef.current, 0);
    }, 1500);
  };

  // Advance to next question or complete
  const advanceToNextQuestion = (latestScore?: number, latestCorrect?: number, latestStreak?: number) => {
    if (!quiz || isDisqualifiedRef.current) return;
    const finalScore = typeof latestScore === 'number' ? latestScore : scoreRef.current;
    const finalCorrect = typeof latestCorrect === 'number' ? latestCorrect : correctCountRef.current;
    const finalStreak = typeof latestStreak === 'number' ? latestStreak : streakRef.current;

    const nextIdx = currentIdx + 1;
    if (nextIdx < quiz.questions.length) {
      setCurrentIdx(nextIdx);
      // Auto-save save point to local safeStorage
      if (session && selectedMember) {
        safeStorage.set(`ec_arena_save_${session.id}_${selectedMember.id}`, JSON.stringify({
          currentIdx: nextIdx,
          score: finalScore,
          streak: finalStreak,
          correctCount: finalCorrect,
          answers: answersRef.current,
          savedAt: Date.now()
        }));
      }
    } else {
      handleFinishQuiz(finalScore, finalCorrect);
    }
  };

  // Handle student clicking one of the 4 options (0: Red, 1: Blue, 2: Yellow, 3: Green)
  const handleSelectOption = async (optIdx: number) => {
    if (selectedOption !== null || answerState !== 'idle' || !quiz || !session) return;

    if (timerRef.current) clearInterval(timerRef.current);

    setSelectedOption(optIdx);
    const currentQ = quiz.questions[currentIdx];
    const elapsedSec = (Date.now() - questionStartMs.current) / 1000;
    const timeLimit = currentQ.time_limit || 20;

    answersRef.current = [
      ...answersRef.current.filter((a) => a.question_id !== currentQ.id),
      {
        question_id: currentQ.id,
        selected_option: optIdx,
        elapsed_sec: Number(elapsedSec.toFixed(2)),
      },
    ];

    let isCorrect = false;
    try {
      const { data: checkRes } = await supabase.rpc('check_quiz_answer', {
        p_session_id: session.id,
        p_question_id: currentQ.id,
        p_selected_option: optIdx,
      });
      if (checkRes?.valid) {
        isCorrect = Boolean(checkRes.is_correct);
        if (typeof checkRes.correct_option === 'number') {
          setRevealedCorrectOption(checkRes.correct_option);
        }
      }
    } catch {
      // Final authoritative scoring still runs in submit_quiz_attempt
    }

    if (isDisqualifiedRef.current) return;

    let newScore = scoreRef.current;
    let newCorrect = correctCountRef.current;
    let newStreak = streakRef.current;

    if (isCorrect) {
      sound.playCorrect();
      setAnswerState('correct');
      const timeFraction = Math.min(1, Math.max(0, elapsedSec / timeLimit));
      const basePoints = Math.round(1000 * (0.5 + 0.5 * (1 - timeFraction)));
      const streakBonus = Math.min(250, streakRef.current * 50);
      const totalForThisQ = basePoints + streakBonus;

      newScore = scoreRef.current + totalForThisQ;
      newCorrect = correctCountRef.current + 1;
      newStreak = streakRef.current + 1;

      scoreRef.current = newScore;
      correctCountRef.current = newCorrect;
      streakRef.current = newStreak;

      setEarnedPoints(totalForThisQ);
      setEarnedBasePoints(basePoints);
      setEarnedStreakBonus(streakBonus);
      setScore(newScore);
      setStreak(newStreak);
      setCorrectCount(newCorrect);
    } else {
      sound.playWrong();
      setAnswerState('wrong');
      newStreak = 0;
      streakRef.current = 0;
      setStreak(0);
    }

    if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
    advanceTimerRef.current = setTimeout(() => {
      advanceToNextQuestion(newScore, newCorrect, newStreak);
    }, 1300);
  };

  // Resume from existing save point
  const handleResumeFromSavePoint = (save: SavePointData) => {
    sound.playSuccess();
    setSession(save.sessionData);
    setQuiz(save.quizData);
    setCurrentIdx(save.currentIdx);
    setScore(save.score);
    scoreRef.current = save.score;
    setStreak(save.streak);
    streakRef.current = save.streak;
    setCorrectCount(save.correctCount);
    correctCountRef.current = save.correctCount;
    answersRef.current = save.answers || [];
    setRevealedCorrectOption(null);
    setStartTime(Date.now() - (save.currentIdx * 20000));
    setIsCompleted(false);
    setPendingSavePoint(null);
    setTabViolationCount(0);
    setShowWarningModal(false);
    showWarningModalRef.current = false;
    setIsDisqualified(false);
    isDisqualifiedRef.current = false;
    hasLeftTabRef.current = false;
  };

  // Handle finish quiz & save via server-side scoring RPC
  const handleFinishQuiz = async (_finalScore?: number, _finalCorrect?: number) => {
    if (!session || !quiz || !selectedMember) return;

    setIsCompleted(true);
    sound.playFanfare();
    confetti({
      particleCount: 120,
      spread: 80,
      origin: { y: 0.6 }
    });

    const totalTime = Math.round((Date.now() - startTime) / 1000);

    try {
      await submitAttemptToServer(session.id, selectedMember.id, totalTime);

      // Safe: Hapus save point HANYA SETELAH Supabase konfirmasi data tersimpan
      safeStorage.remove(`ec_arena_save_${session.id}_${selectedMember.id}`);
      setSubmitError(null);

      // Fetch leaderboard
      const { data: leadData } = await supabase
        .from('quiz_submissions')
        .select('*')
        .eq('session_id', session.id)
        .order('score', { ascending: false });

      if (leadData) {
        setLeaderboard(leadData);
        const myIndex = leadData.findIndex((s) => s.member_id === selectedMember.id);
        setMyRank(myIndex !== -1 ? myIndex + 1 : null);
      }
    } catch (err: any) {
      console.error('Failed to submit quiz:', err);
      setSubmitError('Koneksi internet terputus saat mengirim nilaimu ke server. Tenang, save point nilaimu tetap aman di HP ini! Silakan klik tombol di bawah untuk kirim ulang.');
    }
  };

  // Handle retry submission if network dropped at completion
  const handleRetrySubmit = async () => {
    if (!session || !quiz || !selectedMember) return;
    setIsRetryingSubmit(true);
    setSubmitError(null);

    const totalTime = Math.round((Date.now() - startTime) / 1000);

    try {
      await submitAttemptToServer(session.id, selectedMember.id, totalTime);

      safeStorage.remove(`ec_arena_save_${session.id}_${selectedMember.id}`);
      sound.playSuccess();
      confetti({ particleCount: 60, spread: 50 });
      fetchLeaderboardData(session.id);
    } catch (err: any) {
      console.error('Retry submission failed:', err);
      sound.playError();
      setSubmitError('Masih gagal terhubung ke server: ' + (err.message || 'Cek kuota/sinyal HP kamu lalu coba lagi.'));
    } finally {
      setIsRetryingSubmit(false);
    }
  };

  // Handle Join Form Submit
  const handleJoin = async (e?: React.FormEvent, spectateOnly = false) => {
    if (e) e.preventDefault();
    setJoinError(null);

    const cleanToken = tokenInput.trim().toUpperCase();
    if (!cleanToken) {
      sound.playError();
      setJoinError('Silakan masukkan Token Ruangan yang tertera di papan tulis!');
      return;
    }

    if (!selectedMember) {
      sound.playError();
      setJoinError('Silakan pilih namamu terlebih dahulu!');
      return;
    }

    setIsJoining(true);
    try {
      // 1. Fetch active session & sanitized quiz via server RPC (omits correct_option)
      const { data: quizRes, error: quizRpcErr } = await supabase.rpc('get_public_quiz', {
        p_room_code: cleanToken,
      });

      if (quizRpcErr) throw quizRpcErr;

      if (!quizRes?.found || !quizRes.session || !quizRes.quiz) {
        sound.playError();
        setJoinError(
          quizRes?.message ||
            `Token "${cleanToken}" tidak ditemukan atau sesi kuis belum dibuka oleh kakak mentor!`
        );
        return;
      }

      const sessionData = quizRes.session as QuizSession;
      const quizData = quizRes.quiz as Quiz;

      // 3. Check if student already submitted for this session
      const { data: existingSub } = await supabase
        .from('quiz_submissions')
        .select('*')
        .eq('session_id', sessionData.id)
        .eq('member_id', selectedMember.id)
        .maybeSingle();

      if (existingSub) {
        // Already submitted: show completed screen immediately (Score & Leaderboard)
        sound.playSuccess();
        setSession(sessionData);
        setQuiz(quizData);
        setScore(existingSub.score);
        scoreRef.current = existingSub.score;
        setCorrectCount(existingSub.correct_answers);
        correctCountRef.current = existingSub.correct_answers;
        setIsSpectating(false);
        setIsCompleted(true);

        fetchLeaderboardData(sessionData.id);
        return;
      }

      // If user chose Spectator mode (only wants to see the leaderboard first without submitting yet)
      if (spectateOnly) {
        sound.playSuccess();
        setSession(sessionData);
        setQuiz(quizData);
        setIsSpectating(true);
        setIsCompleted(true);
        fetchLeaderboardData(sessionData.id);
        return;
      }

      // 4. Check for existing Save Point recovery
      const saveKey = `ec_arena_save_${sessionData.id}_${selectedMember.id}`;
      const rawSave = safeStorage.get(saveKey);
      if (rawSave) {
        try {
          const parsed = JSON.parse(rawSave);
          if (
            parsed &&
            typeof parsed.currentIdx === 'number' &&
            parsed.currentIdx > 0 &&
            parsed.currentIdx < quizData.questions.length &&
            Date.now() - (parsed.savedAt || 0) < 3 * 3600 * 1000
          ) {
            sound.playPop();
            setPendingSavePoint({
              sessionData,
              quizData,
              currentIdx: parsed.currentIdx,
              score: parsed.score || 0,
              streak: parsed.streak || 0,
              correctCount: parsed.correctCount || 0,
              answers: Array.isArray(parsed.answers) ? parsed.answers : [],
              savedAt: parsed.savedAt
            });
            return;
          }
        } catch {
          safeStorage.remove(saveKey);
        }
      }

      sound.playSuccess();
      setSession(sessionData);
      setQuiz(quizData);
      setCurrentIdx(0);
      setScore(0);
      scoreRef.current = 0;
      setStreak(0);
      streakRef.current = 0;
      setCorrectCount(0);
      correctCountRef.current = 0;
      answersRef.current = [];
      setRevealedCorrectOption(null);
      setStartTime(Date.now());
      setIsSpectating(false);
      setIsCompleted(false);
      setTabViolationCount(0);
      setShowWarningModal(false);
      showWarningModalRef.current = false;
      setIsDisqualified(false);
      isDisqualifiedRef.current = false;
      hasLeftTabRef.current = false;
    } catch (err: any) {
      sound.playError();
      setJoinError('Terjadi kendala jaringan: ' + (err.message || err));
    } finally {
      setIsJoining(false);
    }
  };

  // VIEW 1: JOIN FORM (LOBBY ENTRANCE)
  if (!session || !quiz) {
    return (
      <div className="w-full max-w-md mx-auto px-4 py-8 animate-fade-in relative">
        {/* MODAL PEMULIHAN SAVE POINT */}
        {pendingSavePoint && selectedMember && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fade-in">
            <div className="bg-white rounded-3xl border-2 border-green-500 shadow-[0_8px_0_0_#16a34a] max-w-sm w-full p-6 space-y-4">
              <div className="text-center space-y-2">
                <div className="w-12 h-12 rounded-2xl bg-green-100 text-green-700 flex items-center justify-center mx-auto border border-green-200">
                  <Sparkles className="w-6 h-6" />
                </div>
                <h4 className="text-base font-black text-slate-900 inline-flex items-center justify-center gap-1.5">
                  <Save className="w-4 h-4 text-green-600 shrink-0" />
                  <span>Save Point Kuis Ditemukan!</span>
                </h4>
                <p className="text-xs font-medium text-slate-600 leading-relaxed">
                  Hai <strong className="text-slate-900 font-black">{selectedMember.name}</strong>, kuis kamu sebelumnya terhenti di 
                  <strong className="text-blue-600 font-black"> Soal ke-{pendingSavePoint.currentIdx + 1}</strong> dengan perolehan 
                  <strong className="text-green-700 font-black"> {pendingSavePoint.score} Poin</strong>.
                </p>
              </div>

              <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 text-xs space-y-1.5">
                <div className="flex justify-between text-slate-600 font-bold">
                  <span>Progres Soal:</span>
                  <span className="font-black text-slate-900">Nomor {pendingSavePoint.currentIdx + 1} dari {pendingSavePoint.quizData.questions.length}</span>
                </div>
                <div className="flex justify-between text-slate-600 font-bold">
                  <span>Skor Sementara:</span>
                  <span className="font-black text-blue-600">{pendingSavePoint.score} Poin</span>
                </div>
                <div className="flex justify-between text-slate-600 font-bold">
                  <span>Jawaban Benar:</span>
                  <span className="font-black text-green-700">{pendingSavePoint.correctCount} Soal</span>
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <TactileButton
                  variant="emerald"
                  size="md"
                  className="w-full"
                  onClick={() => handleResumeFromSavePoint(pendingSavePoint)}
                >
                  <Play className="w-4 h-4" />
                  <span>Lanjutkan Soal ke-{pendingSavePoint.currentIdx + 1}</span>
                </TactileButton>

                <p className="text-[11px] text-center font-bold text-slate-400 pt-1">
                  *Untuk mengulang kuis dari awal, silakan minta izin kakak mentor untuk me-reset di dashboard.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Header */}
        <div className="text-center mb-4 space-y-2">
          <div className="w-16 h-16 mx-auto rounded-3xl bg-blue-600 text-white flex items-center justify-center border-2 border-blue-800 shadow-[0_6px_0_0_#1e3a8a]">
            <Gamepad2 className="w-9 h-9" />
          </div>
          <h2 className="text-2xl font-black text-slate-900 tracking-tight">
            EC Arena — Kuis Live
          </h2>
          <p className="text-xs font-bold text-slate-500">
            English Club SMKN 1 Purbalingga (Pekan Praktik)
          </p>
        </div>

        {/* Join Box */}
        <div className="bg-white rounded-3xl border-2 border-slate-200 shadow-[0_6px_0_0_#e2e8f0] p-6 space-y-4 animate-fade-in">
          <form onSubmit={handleJoin} className="space-y-4">
            {/* Token Input */}
            <div>
              <label className="block text-xs font-black uppercase tracking-wider text-slate-700 mb-1.5 text-center">
                1. Masukkan Token Ruangan
              </label>
              <input
                type="text"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value.toUpperCase())}
                placeholder="Contoh: SMEGA"
                maxLength={8}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                className="w-full px-4 py-3 bg-slate-50 border-2 border-slate-200 rounded-2xl text-center font-mono font-black text-xl text-blue-600 tracking-widest uppercase focus:bg-white focus:border-blue-600 focus:outline-none transition-colors"
                autoFocus
              />
              <p className="text-[11px] text-slate-400 font-medium text-center mt-1">
                *Lihat token yang ditulis kakak mentor di papan tulis kelasmu
              </p>
            </div>

            {/* Member Selector */}
            <div>
              <label className="block text-xs font-black uppercase tracking-wider text-slate-700 mb-1.5 text-center">
                2. Cari & Pilih Namamu (A21)
              </label>

              {selectedMember ? (
                <div className="p-3.5 rounded-2xl bg-blue-50 border-2 border-blue-300 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <UserCheck className="w-5 h-5 text-blue-600 shrink-0" />
                    <div>
                      <p className="text-xs font-black text-slate-900">{selectedMember.name}</p>
                      <p className="text-[11px] font-bold text-blue-700">{selectedMember.class_name}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      sound.playPop();
                      setSelectedMember(null);
                      setSearchQuery('');
                    }}
                    className="text-xs font-black text-slate-400 hover:text-slate-700 px-2 py-1 rounded-lg hover:bg-white/80 transition-colors"
                  >
                    Ganti
                  </button>
                </div>
              ) : (
                <div className="relative">
                  <div className="relative flex items-center">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Ketik minimal 2 huruf namamu..."
                      className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border-2 border-slate-200 rounded-2xl text-xs font-bold text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:outline-none transition-colors"
                    />
                  </div>

                  {/* Suggestions list only when query >= 2 */}
                  {searchQuery.trim().length >= 2 && (
                    <div className="mt-2 max-h-48 overflow-y-auto divide-y divide-slate-100 rounded-2xl border-2 border-blue-500 bg-white shadow-lg">
                      {filteredMembers.length === 0 ? (
                        <div className="p-3 text-center text-xs text-slate-400 font-bold">
                          Nama tidak ditemukan di Angkatan 21
                        </div>
                      ) : (
                        <>
                          <div className="px-3 py-1.5 bg-blue-50 text-[10px] font-black text-blue-900 border-b border-blue-200">
                            Klik namamu untuk memilih:
                          </div>
                          {filteredMembers.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                sound.playPop();
                                setSelectedMember(m);
                                setSearchQuery('');
                              }}
                              className="w-full text-left px-3.5 py-2.5 hover:bg-blue-50 transition-colors flex items-center justify-between"
                            >
                              <span className="text-xs font-black text-slate-800">{m.name}</span>
                              <span className="text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-lg border border-blue-200">
                                {m.class_name}
                              </span>
                            </button>
                          ))}
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Error Message */}
            {joinError && (
              <div className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                <span>{joinError}</span>
              </div>
            )}

            {/* Action Buttons: Masuk Arena & Lihat Papan Skor Live */}
            <div className="space-y-2 pt-1">
              <TactileButton
                type="submit"
                variant="brand"
                size="lg"
                className="w-full py-3.5 text-base"
                disabled={!tokenInput.trim() || !selectedMember || isJoining}
              >
                <Gamepad2 className="w-5 h-5" />
                <span>{isJoining ? 'MENGHUBUNGKAN...' : 'MASUK ARENA'}</span>
              </TactileButton>

              <TactileButton
                type="button"
                variant="white"
                size="md"
                className="w-full text-slate-700 hover:text-yellow-700 font-black border-2 border-slate-200"
                disabled={!tokenInput.trim() || !selectedMember || isJoining}
                onClick={() => handleJoin(undefined, true)}
              >
                <Trophy className="w-4 h-4 text-yellow-500" />
                <span>Lihat Papan Skor Live Saja</span>
              </TactileButton>
            </div>

            {/* Back Button */}
            <button
              type="button"
              onClick={() => {
                sound.playPop();
                onBackToHome();
              }}
              className="w-full flex items-center justify-center gap-1.5 text-xs font-black text-slate-400 hover:text-slate-700 pt-2 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali ke Halaman Presensi</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  // VIEW: DISQUALIFIED SCREEN (LOCKED OUT DUE TO 2ND STRIKE)
  if (isDisqualified) {
    return (
      <div className="w-full max-w-lg mx-auto px-4 py-8 animate-fade-in space-y-6">
        <div className="bg-white rounded-3xl border-2 border-red-400 shadow-[0_8px_0_0_#dc2626] p-6 text-center space-y-5">
          <div className="w-16 h-16 mx-auto rounded-3xl bg-red-100 text-red-600 flex items-center justify-center border-2 border-red-300 shadow-[0_4px_0_0_#fecaca] animate-pulse">
            <Lock className="w-8 h-8" />
          </div>

          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-red-700 bg-red-50 px-3 py-1 rounded-full border border-red-200">
              <ShieldAlert className="w-3.5 h-3.5" />
              Sesi Kuis Terkunci • Disqualified
            </span>
            <h3 className="text-xl font-black text-slate-900 mt-2">
              {selectedMember?.name}
            </h3>
            <p className="text-xs font-bold text-slate-500">{selectedMember?.class_name}</p>
          </div>

          <div className="p-4 rounded-2xl bg-red-50/80 border border-red-200 text-left space-y-2">
            <div className="flex items-center gap-2 text-red-800 font-black text-xs">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              <span>Terdeteksi Berpindah Tab Sebanyak 2 Kali</span>
            </div>
            <p className="text-xs text-red-700 leading-relaxed font-medium">
              Demi menjunjung tinggi kejujuran dan sportivitas bersama, sesi kuis kamu telah dihentikan secara otomatis karena terdeteksi meninggalkan halaman kuis. Skor terakhirmu (<strong className="font-bold text-red-900">{score} PTS</strong>) telah dibekukan ke dalam sistem.
            </p>
          </div>

          <div className="space-y-2 pt-2">
            <TactileButton
              variant="brand"
              size="lg"
              className="w-full py-3.5 text-base"
              onClick={() => {
                sound.playPop();
                if (session) {
                  fetchLeaderboardData(session.id);
                  setIsSpectating(true);
                  setIsCompleted(true);
                  setIsDisqualified(false);
                } else {
                  onBackToHome();
                }
              }}
            >
              <Trophy className="w-5 h-5 text-yellow-300" />
              <span>Lihat Papan Peringkat Live</span>
            </TactileButton>

            <TactileButton
              variant="white"
              size="md"
              className="w-full text-slate-700 font-black border-2 border-slate-200"
              onClick={() => {
                sound.playPop();
                onBackToHome();
              }}
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Kembali ke Halaman Presensi</span>
            </TactileButton>
          </div>
        </div>
      </div>
    );
  }

  // VIEW 2: COMPLETED SCREEN (SCORE & LEADERBOARD)
  if (isCompleted) {
    return (
      <div className="w-full max-w-lg mx-auto px-4 py-8 animate-fade-in space-y-6">
        {isSpectating ? (
          /* Spectator Card (Belum Mengerjakan) */
          <div className="bg-white rounded-3xl border-2 border-blue-400 shadow-[0_8px_0_0_#2563eb] p-6 text-center space-y-4">
            <div className="w-16 h-16 mx-auto rounded-3xl bg-blue-100 text-blue-700 flex items-center justify-center border-2 border-blue-300 shadow-[0_4px_0_0_#93c5fd]">
              <Trophy className="w-9 h-9" />
            </div>

            <div>
              <span className="text-[10px] font-black uppercase tracking-wider text-blue-700 bg-blue-50 px-3 py-1 rounded-full border border-blue-200">
                Mode Penonton • Belum Mengerjakan
              </span>
              <h3 className="text-xl font-black text-slate-900 mt-2">
                {selectedMember?.name}
              </h3>
              <p className="text-xs font-bold text-slate-500">{selectedMember?.class_name}</p>
            </div>

            <p className="text-xs font-medium text-slate-600 leading-relaxed">
              Kamu telah login ke arena dengan Token <strong className="font-mono text-blue-700 font-black">{session?.room_code}</strong>. Kamu dapat memantau peringkat kuis secara live atau mulai berkompetisi sekarang!
            </p>

            <TactileButton
              variant="brand"
              size="lg"
              className="w-full py-3.5 text-base"
              onClick={() => {
                sound.playPop();
                if (session && selectedMember) {
                  const saveKey = `ec_arena_save_${session.id}_${selectedMember.id}`;
                  const rawSave = safeStorage.get(saveKey);
                  if (rawSave && quiz) {
                    try {
                      const parsed = JSON.parse(rawSave);
                      if (
                        parsed &&
                        typeof parsed.currentIdx === 'number' &&
                        parsed.currentIdx > 0 &&
                        parsed.currentIdx < quiz.questions.length &&
                        Date.now() - (parsed.savedAt || 0) < 3 * 3600 * 1000
                      ) {
                        setPendingSavePoint({
                          sessionData: session,
                          quizData: quiz,
                          currentIdx: parsed.currentIdx,
                          score: parsed.score || 0,
                          streak: parsed.streak || 0,
                          correctCount: parsed.correctCount || 0,
                          savedAt: parsed.savedAt
                        });
                        setIsCompleted(false);
                        setIsSpectating(false);
                        return;
                      }
                    } catch {
                      safeStorage.remove(saveKey);
                    }
                  }
                }
                setIsSpectating(false);
                setIsCompleted(false);
                setCurrentIdx(0);
                setScore(0);
                scoreRef.current = 0;
                setStreak(0);
                streakRef.current = 0;
                setCorrectCount(0);
                correctCountRef.current = 0;
                setStartTime(Date.now());
              }}
            >
              <Gamepad2 className="w-5 h-5" />
              <span>Mulai Kerjakan Kuis Sekarang</span>
            </TactileButton>
          </div>
        ) : (
          /* Victory Card */
          <div className="bg-white rounded-3xl border-2 border-yellow-400 shadow-[0_8px_0_0_#ca8a04] p-6 text-center space-y-4">
            <div className="w-16 h-16 mx-auto rounded-3xl bg-gradient-to-br from-yellow-400 to-yellow-600 text-slate-950 flex items-center justify-center border-2 border-yellow-700 shadow-[0_4px_0_0_#a16207]">
              <Trophy className="w-9 h-9" />
            </div>

            <div>
              <span className="text-[10px] font-black uppercase tracking-wider text-yellow-800 bg-yellow-50 px-3 py-1 rounded-full border border-yellow-200">
                Kuis Selesai! Luar Biasa!
              </span>
              <h3 className="text-xl font-black text-slate-900 mt-2">
                {selectedMember?.name}
              </h3>
              <p className="text-xs font-bold text-slate-500">{selectedMember?.class_name}</p>
            </div>

            {/* Stats Badges */}
            <div className="grid grid-cols-3 gap-2 pt-2">
              <div className="bg-slate-50 p-3 rounded-2xl border-2 border-slate-200">
                <span className="text-[10px] font-black uppercase text-slate-400 block mb-0.5">
                  Skor Akhir
                </span>
                <span className="text-lg font-black text-blue-600">{score}</span>
              </div>
              <div className="bg-slate-50 p-3 rounded-2xl border-2 border-slate-200">
                <span className="text-[10px] font-black uppercase text-slate-400 block mb-0.5">
                  Benar
                </span>
                <span className="text-lg font-black text-green-600">
                  {correctCount} <span className="text-xs text-slate-400">/ {quiz?.questions.length}</span>
                </span>
              </div>
              <div className="bg-slate-50 p-3 rounded-2xl border-2 border-slate-200">
                <span className="text-[10px] font-black uppercase text-slate-400 block mb-0.5">
                  Peringkat
                </span>
                <span className="text-lg font-black text-yellow-700">
                  {myRank ? `#${myRank}` : '-'}
                </span>
              </div>
            </div>

            {/* Encouraging message / Submit Error Retry Banner */}
            {submitError ? (
              <div className="p-3.5 rounded-2xl bg-red-50 border-2 border-red-300 text-left space-y-2.5 mt-2 animate-fade-in">
                <div className="flex items-start gap-2 text-red-800 text-xs font-bold">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <p>{submitError}</p>
                </div>
                <TactileButton
                  variant="brand"
                  size="sm"
                  className="w-full"
                  disabled={isRetryingSubmit}
                  onClick={handleRetrySubmit}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRetryingSubmit ? 'animate-spin' : ''}`} />
                  <span>{isRetryingSubmit ? 'Mengirim Ulang...' : 'Kirim Ulang Nilai Sekarang'}</span>
                </TactileButton>
              </div>
            ) : (
              <p className="text-xs font-medium text-slate-600 leading-relaxed pt-1">
                Skormu telah tercatat di papan peringkat gabungan seluruh 3 ruangan!
              </p>
            )}
          </div>
        )}

        {/* Live Leaderboard */}
        <div className="bg-white rounded-3xl border-2 border-slate-200 shadow-[0_6px_0_0_#e2e8f0] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-slate-100 pb-3">
            <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <Trophy className="w-4 h-4 text-yellow-500" />
              <span>Klasemen Sementara (Seluruh Ruangan)</span>
            </h4>
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase text-green-700 bg-green-50 px-2 py-0.5 rounded-full border border-green-200">
                <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-ping" />
                Live
              </span>
              <span className="text-[11px] font-bold text-slate-400">
                {leaderboard.length} Siswa Selesai
              </span>
              <button
                type="button"
                onClick={() => {
                  sound.playPop();
                  if (session) fetchLeaderboardData(session.id);
                }}
                disabled={isLeaderboardLoading}
                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                title="Segarkan papan skor"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLeaderboardLoading ? 'animate-spin text-blue-600' : ''}`} />
              </button>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border-2 border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 border-b-2 border-slate-200 text-slate-600 uppercase font-black tracking-wider text-[10px]">
                <tr>
                  <th className="py-2.5 px-3 text-center w-10">#</th>
                  <th className="py-2.5 px-3">Nama</th>
                  <th className="py-2.5 px-3 text-center">Benar</th>
                  <th className="py-2.5 px-3 text-right">Skor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-bold text-slate-800">
                {leaderboard.map((sub, idx) => {
                  const isMe = sub.member_id === selectedMember?.id;
                  return (
                    <tr
                      key={sub.id || idx}
                      className={
                        isMe
                          ? 'bg-blue-50/80 font-black border-l-4 border-blue-600'
                          : idx === 0
                          ? 'bg-yellow-50/50'
                          : 'hover:bg-slate-50'
                      }
                    >
                      <td className="py-2.5 px-3 text-center font-black">
                        {idx === 0 || idx === 1 || idx === 2 ? (
                          <EcMedalIcon rank={(idx + 1) as 1 | 2 | 3} className="w-6 h-6 mx-auto" />
                        ) : (
                          idx + 1
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5">
                          <span>{sub.member_name}</span>
                          {isMe && (
                            <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[9px] font-black uppercase">
                              Kamu
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-400 font-medium">{sub.class_name}</span>
                      </td>
                      <td className="py-2.5 px-3 text-center text-green-700 font-black">
                        {sub.correct_answers}/{sub.total_questions}
                      </td>
                      <td className="py-2.5 px-3 text-right font-black text-blue-600">
                        {sub.score}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="space-y-2 pt-2">
            <TactileButton
              variant="white"
              size="md"
              className="w-full text-slate-600 border-2 border-slate-200"
              onClick={() => {
                sound.playPop();
                setSession(null);
                setQuiz(null);
                setIsCompleted(false);
                setIsSpectating(false);
                setSelectedMember(null);
              }}
            >
              <LogOut className="w-4 h-4" />
              <span>Ganti Siswa / Keluar Arena</span>
            </TactileButton>

            <TactileButton
              variant="brand"
              size="md"
              className="w-full"
              onClick={() => {
                sound.playPop();
                onBackToHome();
              }}
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Kembali ke Halaman Presensi</span>
            </TactileButton>
          </div>
        </div>
      </div>
    );
  }

  // VIEW 3: ACTIVE QUESTION PLAYING SCREEN
  const currentQ = quiz.questions[currentIdx];
  const progressPercent = Math.round(((currentIdx + 1) / quiz.questions.length) * 100);

  return (
    <div className="w-full max-w-lg mx-auto px-4 py-4 min-h-screen flex flex-col justify-between animate-fade-in">
      {/* Top Header: Progress, Score & Streak */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs font-black">
          <div className="flex items-center gap-2">
            <span className="px-3 py-1 rounded-xl bg-slate-900 text-white">
              {currentIdx + 1} / {quiz.questions.length}
            </span>
            {streak > 1 && (
              <span className={`px-2.5 py-1 rounded-xl flex items-center gap-1.5 font-black text-xs transition-[transform,box-shadow,background-color,border-color,color] shadow-sm ${
                streak >= 5
                  ? 'bg-gradient-to-r from-red-500 to-yellow-500 text-white animate-bounce'
                  : streak >= 3
                  ? 'bg-gradient-to-r from-yellow-500 to-yellow-500 text-white animate-pulse'
                  : 'bg-yellow-100 text-yellow-900'
              }`}>
                <Flame className={`w-3.5 h-3.5 ${streak >= 3 ? 'text-yellow-200 fill-yellow-200' : 'text-yellow-500 fill-yellow-500'}`} />
                <span>
                  {streak >= 5 ? `SUPERNOVA x${streak}!` : streak >= 3 ? `HOT STREAK x${streak}!` : `Streak x${streak}`}
                </span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 font-mono text-sm font-black text-blue-600 bg-blue-50 px-3 py-1 rounded-xl border border-blue-200">
            <span>{score} PTS</span>
          </div>
        </div>

        {/* Progress bar */}
        <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
          <div
            className="h-full bg-blue-600 transition-[transform,box-shadow,background-color,border-color,color] duration-300 rounded-full"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      {/* Center: Timer & Question Text */}
      <div className="my-auto py-6 space-y-4">
        {/* Circular Countdown Display */}
        <div className="flex items-center justify-center">
          <div
            className={`w-16 h-16 rounded-full border-4 flex items-center justify-center font-black text-2xl transition-[transform,box-shadow,background-color,border-color,color] shadow-md ${
              timeLeft <= 5
                ? 'border-red-500 text-red-600 bg-red-50 animate-pulse scale-110'
                : 'border-blue-500 text-blue-600 bg-white'
            }`}
          >
            {timeLeft}
          </div>
        </div>

        {/* Question Box */}
        <div className={`bg-white rounded-3xl border-2 transition-[transform,box-shadow,background-color,border-color,color] duration-300 p-6 text-center ${
          streak >= 5
            ? 'border-yellow-400 ring-4 ring-yellow-400/30 shadow-[0_6px_0_0_#eab308]'
            : streak >= 3
            ? 'border-yellow-300 ring-2 ring-yellow-300/30 shadow-[0_6px_0_0_#facc15]'
            : 'border-slate-200 shadow-[0_6px_0_0_#e2e8f0]'
        }`}>
          <div className="flex items-center justify-center gap-2 mb-2">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
              Pertanyaan Bahasa Inggris
            </span>
            {streak >= 3 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-red-500 text-white animate-pulse shadow-sm">
                <EcStreakFlame className="w-3.5 h-3.5" />
                <span>ON FIRE!</span>
              </span>
            )}
          </div>
          <h3 className="text-lg sm:text-xl font-black text-slate-900 leading-snug">
            {currentQ.question}
          </h3>
        </div>

        {/* Feedback Badge on Answer */}
        {answerState !== 'idle' && (
          <div
            className={`p-3.5 rounded-2xl border-2 text-center font-black transition-[transform,box-shadow,background-color,border-color,color] ${
              answerState === 'correct'
                ? 'bg-green-50 border-green-400 text-green-900 shadow-[0_4px_0_0_#4ade80]'
                : answerState === 'wrong'
                ? 'bg-red-50 border-red-400 text-red-900 shadow-[0_4px_0_0_#ef4444]'
                : 'bg-yellow-50 border-yellow-400 text-yellow-900 shadow-[0_4px_0_0_#facc15]'
            }`}
          >
            {answerState === 'correct' && (
              <div className="space-y-1">
                <div className="text-base sm:text-lg flex items-center justify-center gap-1.5 text-green-700">
                  <span>✓ BENAR!</span>
                  <span className="text-green-950 font-black">+{earnedPoints} Poin</span>
                  <EcStreakFlame className="w-4 h-4" />
                </div>
                <div className="text-xs text-green-700 flex items-center justify-center gap-3 font-bold">
                  <span className="inline-flex items-center gap-1">
                    <Zap className="w-3.5 h-3.5" />
                    <span>Kecepatan: +{earnedBasePoints}</span>
                  </span>
                  {earnedStreakBonus > 0 && (
                    <span className="inline-flex items-center gap-1 text-yellow-800 font-black">
                      <EcStreakFlame className="w-3.5 h-3.5" />
                      <span>Bonus Streak ({streak}x): +{earnedStreakBonus}</span>
                    </span>
                  )}
                </div>
              </div>
            )}
            {answerState === 'wrong' && (
              <div className="text-sm sm:text-base text-red-700">
                ✕ YAH, KURANG TEPAT! <span className="text-xs block font-bold text-red-500 mt-0.5">Streak kembali ke 0</span>
              </div>
            )}
            {answerState === 'timeout' && (
              <div className="text-sm sm:text-base text-yellow-800">
                <span className="inline-flex items-center justify-center gap-1.5">
                  <Clock className="w-4 h-4" />
                  <span>WAKTU HABIS!</span>
                </span>
                <span className="text-xs block font-bold text-yellow-700 mt-0.5">Streak kembali ke 0</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom: 4 Chunky 3D Tactile Buttons */}
      <div className="grid grid-cols-2 gap-3 pb-6">
        {/* Option A (Red) */}
        <button
          type="button"
          disabled={selectedOption !== null || answerState !== 'idle'}
          onClick={() => handleSelectOption(0)}
          className={`min-h-[112px] rounded-2xl border-2 p-3 font-black transition-[transform,box-shadow,background-color,border-color,color] flex flex-col items-center justify-between select-none ${
            selectedOption === 0
              ? answerState === 'correct'
                ? 'bg-green-500 border-green-700 text-white shadow-none translate-y-1'
                : answerState === 'idle'
                ? 'bg-red-600 border-red-800 text-white shadow-none translate-y-1 opacity-90'
                : 'bg-red-700 border-red-900 text-white shadow-none translate-y-1'
              : answerState !== 'idle' && revealedCorrectOption === 0
              ? 'bg-red-600 border-red-800 text-white ring-4 ring-green-400 animate-pulse'
              : 'bg-red-600 hover:bg-red-500 border-red-800 text-white shadow-[0_5px_0_0_#991b1b] active:shadow-none active:translate-y-1'
          }`}
        >
          <div className="w-full flex items-center justify-start">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-black/20 text-xs font-black tracking-wider text-white">
              <EcAnswerShape shape="triangle" className="w-3.5 h-3.5" />
              <span>A</span>
            </span>
          </div>
          <div className="my-auto w-full text-center py-1">
            <span className="text-sm sm:text-base font-extrabold leading-snug line-clamp-3">
              {currentQ.option_a}
            </span>
          </div>
        </button>

        {/* Option B (Blue) */}
        <button
          type="button"
          disabled={selectedOption !== null || answerState !== 'idle'}
          onClick={() => handleSelectOption(1)}
          className={`min-h-[112px] rounded-2xl border-2 p-3 font-black transition-[transform,box-shadow,background-color,border-color,color] flex flex-col items-center justify-between select-none ${
            selectedOption === 1
              ? answerState === 'correct'
                ? 'bg-green-500 border-green-700 text-white shadow-none translate-y-1'
                : answerState === 'idle'
                ? 'bg-blue-600 border-blue-800 text-white shadow-none translate-y-1 opacity-90'
                : 'bg-blue-800 border-blue-950 text-white shadow-none translate-y-1'
              : answerState !== 'idle' && revealedCorrectOption === 1
              ? 'bg-blue-600 border-blue-800 text-white ring-4 ring-green-400 animate-pulse'
              : 'bg-blue-600 hover:bg-blue-500 border-blue-800 text-white shadow-[0_5px_0_0_#1e3a8a] active:shadow-none active:translate-y-1'
          }`}
        >
          <div className="w-full flex items-center justify-start">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-black/20 text-xs font-black tracking-wider text-white">
              <EcAnswerShape shape="diamond" className="w-3.5 h-3.5" />
              <span>B</span>
            </span>
          </div>
          <div className="my-auto w-full text-center py-1">
            <span className="text-sm sm:text-base font-extrabold leading-snug line-clamp-3">
              {currentQ.option_b}
            </span>
          </div>
        </button>

        {/* Option C (Yellow) */}
        <button
          type="button"
          disabled={selectedOption !== null || answerState !== 'idle'}
          onClick={() => handleSelectOption(2)}
          className={`min-h-[112px] rounded-2xl border-2 p-3 font-black transition-[transform,box-shadow,background-color,border-color,color] flex flex-col items-center justify-between select-none ${
            selectedOption === 2
              ? answerState === 'correct'
                ? 'bg-green-500 border-green-700 text-white shadow-none translate-y-1'
                : answerState === 'idle'
                ? 'bg-yellow-400 border-yellow-600 text-slate-950 shadow-none translate-y-1 opacity-90'
                : 'bg-yellow-700 border-yellow-900 text-white shadow-none translate-y-1'
              : answerState !== 'idle' && revealedCorrectOption === 2
              ? 'bg-yellow-400 border-yellow-600 text-slate-950 ring-4 ring-green-400 animate-pulse'
              : 'bg-yellow-400 hover:bg-yellow-300 border-yellow-600 text-slate-950 shadow-[0_5px_0_0_#a16207] active:shadow-none active:translate-y-1'
          }`}
        >
          <div className="w-full flex items-center justify-start">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-black/15 text-xs font-black tracking-wider text-slate-950">
              <EcAnswerShape shape="circle" className="w-3.5 h-3.5" />
              <span>C</span>
            </span>
          </div>
          <div className="my-auto w-full text-center py-1">
            <span className="text-sm sm:text-base font-extrabold leading-snug line-clamp-3 text-slate-950">
              {currentQ.option_c}
            </span>
          </div>
        </button>

        {/* Option D (Green) */}
        <button
          type="button"
          disabled={selectedOption !== null || answerState !== 'idle'}
          onClick={() => handleSelectOption(3)}
          className={`min-h-[112px] rounded-2xl border-2 p-3 font-black transition-[transform,box-shadow,background-color,border-color,color] flex flex-col items-center justify-between select-none ${
            selectedOption === 3
              ? answerState === 'correct'
                ? 'bg-green-500 border-green-700 text-white shadow-none translate-y-1'
                : answerState === 'idle'
                ? 'bg-green-600 border-green-800 text-white shadow-none translate-y-1 opacity-90'
                : 'bg-green-800 border-green-950 text-white shadow-none translate-y-1'
              : answerState !== 'idle' && revealedCorrectOption === 3
              ? 'bg-green-600 border-green-800 text-white ring-4 ring-green-400 animate-pulse'
              : 'bg-green-600 hover:bg-green-500 border-green-800 text-white shadow-[0_5px_0_0_#15803d] active:shadow-none active:translate-y-1'
          }`}
        >
          <div className="w-full flex items-center justify-start">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-black/20 text-xs font-black tracking-wider text-white">
              <EcAnswerShape shape="square" className="w-3.5 h-3.5" />
              <span>D</span>
            </span>
          </div>
          <div className="my-auto w-full text-center py-1">
            <span className="text-sm sm:text-base font-extrabold leading-snug line-clamp-3">
              {currentQ.option_d}
            </span>
          </div>
        </button>
      </div>

      {/* MODAL PERINGATAN INTEGRITAS: STRIKE 1 PINDAH TAB */}
      {showWarningModal && !isDisqualified && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-sm bg-white rounded-3xl border-2 border-yellow-400 shadow-[0_8px_0_0_#ca8a04] p-6 text-center space-y-4 animate-scale-up">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-yellow-100 text-yellow-700 flex items-center justify-center border-2 border-yellow-300 shadow-[0_4px_0_0_#fde047] animate-bounce">
              <BellRing className="w-7 h-7" />
            </div>

            <div className="space-y-1">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-yellow-800 bg-yellow-50 px-3 py-1 rounded-full border border-yellow-200">
                <AlertTriangle className="w-3.5 h-3.5 text-yellow-700" />
                Peringatan Berpindah Tab ({tabViolationCount}/2)
              </span>
              <h3 className="text-lg font-black text-slate-900 mt-2">
                Jangan Tinggalkan Layar Kuis!
              </h3>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed font-medium">
              Kamu terdeteksi baru saja berpindah tab atau membuka aplikasi lain. Tetaplah fokus di halaman kuis ini.
            </p>

            <div className="p-3 bg-red-50 rounded-2xl border border-red-200 text-left">
              <p className="text-[11px] text-red-700 font-bold leading-normal flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>Peringatan Terakhir: Jika kamu berpindah tab sekali lagi, sesi kuismu akan otomatis <strong>DIKUNCI</strong> dan <strong>DINYATAKAN GUGUR</strong>!</span>
              </p>
            </div>

            <TactileButton
              variant="brand"
              size="lg"
              className="w-full py-3.5 text-sm"
              onClick={() => {
                sound.playPop();
                setShowWarningModal(false);
                showWarningModalRef.current = false;
              }}
            >
              <Gamepad2 className="w-4 h-4" />
              <span>Saya Mengerti, Lanjutkan Kuis!</span>
            </TactileButton>
          </div>
        </div>
      )}
    </div>
  );
};
