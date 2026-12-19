import { doc, getDoc, increment, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  AI_COOLDOWN_MS,
  AI_DAILY_LIMIT,
  AI_MAX_QUESTION_COUNT,
  AI_MAX_SOURCE_TEXT_LENGTH,
  AI_MODEL_NAME,
  AiServiceError,
  buildInjectionSafeGradingPrompt,
  buildQuestionGenerationPrompt,
  canConsumeAiQuota,
  getRemainingCooldownMs,
  getTodayUsageKey,
  mapAiError,
  parseAndValidateGeneratedQuestions,
  parseAndValidateGradingSuggestion,
  type AiGeneratedQuestionsResult,
  type AiGradingInput,
  type AiGradingSuggestionResult,
  type AiQuestionGenerationInput,
} from '../lib/aiPolicy';
import { isDemoModeActive, triggerDemoWriteGuard } from '../features/demo/demoStore';
import {
  ensureFirebaseAppCheck,
  firebaseApp,
  isFirebaseConfigured,
  requireFirebaseDb,
} from './firebase';

let lastCallAtMs = 0;

function logAndMapAiError(error: unknown): AiServiceError {
  if (import.meta.env.DEV && !(error instanceof AiServiceError)) {
    const rawCode =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code ?? 'unknown')
        : 'unknown';
    const rawMessage =
      error instanceof Error
        ? error.message
        : typeof error === 'string'
          ? error
          : String(error);
    console.error('[aiService]', { code: rawCode, message: rawMessage });
  }
  return mapAiError(error);
}

/**
 * Single centralized gateway for all AI calls via Firebase AI Logic (Gemini Developer API provider).
 * Zero Gemini API keys are stored or bundled in the client.
 * `firebase/ai` is imported lazily so initial app bundle size does not grow.
 */
async function getLazyGenerativeModel() {
  if (!isFirebaseConfigured || !firebaseApp) {
    throw new AiServiceError(
      'not_configured',
      'AI is not configured yet. Connect Firebase and enable Firebase AI Logic (Gemini Developer API) in Firebase Console.'
    );
  }

  // Always ensure App Check (reCAPTCHA Enterprise) is initialized before any Firebase AI call
  const appCheckInstance = ensureFirebaseAppCheck();
  const { getAI, getGenerativeModel, GoogleAIBackend } = await import('firebase/ai');

  const ai = getAI(firebaseApp, {
    backend: new GoogleAIBackend(),
    // Respect App Check flag (defaults to off until VITE_ENABLE_APP_CHECK="true" is set)
    useLimitedUseAppCheckTokens: Boolean(appCheckInstance),
  });

  return getGenerativeModel(ai, {
    model: AI_MODEL_NAME,
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.4,
    },
  });
}

async function readDailyUsageCount(professorId: string): Promise<number> {
  if (!professorId || isDemoModeActive() || !isFirebaseConfigured) return 0;
  try {
    const db = requireFirebaseDb();
    const dayKey = getTodayUsageKey();
    const snap = await getDoc(doc(db, 'aiUsage', professorId, 'days', dayKey));
    if (!snap.exists()) return 0;
    const data = snap.data() as Record<string, unknown>;
    return typeof data.count === 'number' && Number.isFinite(data.count) ? data.count : 0;
  } catch {
    return 0;
  }
}

async function incrementDailyUsageCount(professorId: string): Promise<void> {
  if (!professorId || isDemoModeActive() || !isFirebaseConfigured) return;
  try {
    const db = requireFirebaseDb();
    const dayKey = getTodayUsageKey();
    await setDoc(
      doc(db, 'aiUsage', professorId, 'days', dayKey),
      {
        professorId,
        dayKey,
        count: increment(1),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Non-fatal if aiUsage rules are not yet published
  }
}

function assertCooldown(skipCooldown = false): void {
  if (skipCooldown) return;
  const remaining = getRemainingCooldownMs(lastCallAtMs, Date.now(), AI_COOLDOWN_MS);
  if (remaining > 0) {
    const sec = Math.ceil(remaining / 1000);
    throw new AiServiceError(
      'cooldown',
      `Please wait ${sec}s before sending another AI request.`
    );
  }
}

export const aiService = {
  getDailyLimit(): number {
    return AI_DAILY_LIMIT;
  },

  getMaxSourceLength(): number {
    return AI_MAX_SOURCE_TEXT_LENGTH;
  },

  async getDailyUsage(professorId: string): Promise<{ used: number; limit: number }> {
    if (isDemoModeActive()) {
      return { used: 4, limit: AI_DAILY_LIMIT };
    }
    const used = await readDailyUsageCount(professorId);
    return { used, limit: AI_DAILY_LIMIT };
  },

  isAvailable(): boolean {
    return isFirebaseConfigured && Boolean(firebaseApp);
  },

  async generateQuestions(params: {
    professorId: string;
    input: AiQuestionGenerationInput;
    startingOrder?: number;
    allowAiFeatures?: boolean;
    skipCooldown?: boolean;
  }): Promise<AiGeneratedQuestionsResult> {
    if (isDemoModeActive()) {
      triggerDemoWriteGuard('generate questions with AI');
      throw new AiServiceError('demo', 'AI generation is disabled in demo mode.');
    }

    if (params.allowAiFeatures === false) {
      throw new AiServiceError(
        'disabled',
        'AI features are disabled for this test. Enable them in Step 3 (Settings).'
      );
    }

    const sourceTrimmed = params.input.sourceText.trim();
    if (sourceTrimmed.length < 3) {
      throw new AiServiceError(
        'invalid_output',
        'Enter a topic or paste source notes before generating questions.'
      );
    }
    if (sourceTrimmed.length > AI_MAX_SOURCE_TEXT_LENGTH) {
      throw new AiServiceError(
        'invalid_output',
        `Source text is too long. Please keep it under ${AI_MAX_SOURCE_TEXT_LENGTH.toLocaleString()} characters.`
      );
    }

    assertCooldown(params.skipCooldown);

    const usedToday = await readDailyUsageCount(params.professorId);
    if (!canConsumeAiQuota(usedToday, AI_DAILY_LIMIT)) {
      throw new AiServiceError(
        'quota',
        `Daily AI generation limit reached (${AI_DAILY_LIMIT}/${AI_DAILY_LIMIT}). Try again tomorrow.`
      );
    }

    const clampedInput: AiQuestionGenerationInput = {
      ...params.input,
      sourceText: sourceTrimmed,
      count: Math.max(1, Math.min(AI_MAX_QUESTION_COUNT, Math.round(params.input.count))),
    };

    try {
      const model = await getLazyGenerativeModel();
      const prompt = buildQuestionGenerationPrompt(clampedInput);
      const response = await model.generateContent(prompt);
      const rawText = response.response.text();

      const parsed = parseAndValidateGeneratedQuestions(rawText, {
        fallbackSubject: clampedInput.subject,
        fallbackDifficulty: clampedInput.difficulty,
        includeExplanation: clampedInput.includeExplanation,
        startingOrder: params.startingOrder ?? 0,
      });

      lastCallAtMs = Date.now();
      await incrementDailyUsageCount(params.professorId);

      return {
        questions: parsed.questions,
        droppedCount: parsed.droppedCount,
        model: AI_MODEL_NAME,
      };
    } catch (err) {
      throw logAndMapAiError(err);
    }
  },

  async suggestGrade(params: {
    professorId: string;
    input: AiGradingInput;
    allowAiFeatures?: boolean;
    skipCooldown?: boolean;
  }): Promise<AiGradingSuggestionResult> {
    if (isDemoModeActive()) {
      triggerDemoWriteGuard('suggest marks with AI');
      throw new AiServiceError('demo', 'AI grading suggestions are disabled in demo mode.');
    }

    if (params.allowAiFeatures === false) {
      throw new AiServiceError(
        'disabled',
        'AI features are disabled for this test. Enable them in Step 3 (Settings).'
      );
    }

    if (!params.input.studentAnswer.trim()) {
      return {
        suggestedMarks: 0,
        reasoning: ['No answer text was submitted by the student.'],
        confidence: 'high',
        model: AI_MODEL_NAME,
      };
    }

    assertCooldown(params.skipCooldown);

    const usedToday = await readDailyUsageCount(params.professorId);
    if (!canConsumeAiQuota(usedToday, AI_DAILY_LIMIT)) {
      throw new AiServiceError(
        'quota',
        `Daily AI usage limit reached (${AI_DAILY_LIMIT}/${AI_DAILY_LIMIT}). Try again tomorrow.`
      );
    }

    try {
      const model = await getLazyGenerativeModel();
      const prompt = buildInjectionSafeGradingPrompt(params.input);
      const response = await model.generateContent(prompt);
      const rawText = response.response.text();
      const parsed = parseAndValidateGradingSuggestion(rawText, params.input.maxMarks, AI_MODEL_NAME);

      lastCallAtMs = Date.now();
      await incrementDailyUsageCount(params.professorId);

      return parsed;
    } catch (err) {
      throw logAndMapAiError(err);
    }
  },
};
