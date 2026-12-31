import { initializeApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  User,
} from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import {
  BookmarkRecord,
  ChatThread,
  CitationLink,
  HistoryEntry,
  StreamId,
  TutorMessage,
  TutorMode,
  UserProfile,
} from "../types/study";

const firebaseConfig = {
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  firestoreDatabaseId: import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || undefined,
};

if (!firebaseConfig.apiKey || !firebaseConfig.projectId) {
  console.error(
    "Missing Firebase environment variables. Copy .env.example to .env and fill in VITE_FIREBASE_* values."
  );
}

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Please check your Firebase configuration.");
    }
  }
}
testConnection();

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function logoutUser(): Promise<void> {
  await signOut(auth);
}

function makeDocId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function sanitizeInterests(items: string[] | undefined): string[] {
  if (!Array.isArray(items)) return [];
  return items
    .map((s) => String(s).trim().slice(0, 50))
    .filter(Boolean)
    .slice(0, 10);
}

export async function ensureUserProfile(
  user: User
): Promise<{ profile: UserProfile; email: string }> {
  const uid = user.uid;
  const userPath = `users/${uid}`;
  const privatePath = `users/${uid}/private/account`;

  try {
    const userRef = doc(db, "users", uid);
    const privateRef = doc(db, "users", uid, "private", "account");

    const [userSnap, privateSnap] = await Promise.all([
      getDoc(userRef),
      getDoc(privateRef),
    ]);

    if (!userSnap.exists()) {
      const displayName = (user.displayName || user.email?.split("@")[0] || "MentoraX Learner").slice(0, 80);
      const photoURL = (user.photoURL || "").slice(0, 500);
      const initialProfile: UserProfile = {
        uid,
        displayName,
        ...(photoURL ? { photoURL } : {}),
        learningLevel: "Undergraduate",
        preferredStyle: "Step-by-Step",
        explanationDepth: "Balanced",
        primaryGoal: "Understand complex concepts deeply and master practice tests.",
        preferredStream: "science",
        interests: ["Physics", "Algorithms", "Economics"],
        customInstructions: "",
        streakDays: 1,
        totalSessions: 0,
        quizzesCompleted: 0,
        avgQuizScore: 0,
      };

      const batch = writeBatch(db);
      batch.set(userRef, {
        ...initialProfile,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (!privateSnap.exists() && user.email) {
        batch.set(privateRef, {
          uid,
          email: user.email.slice(0, 200),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      return { profile: initialProfile, email: user.email || "" };
    }

    const data = userSnap.data() as Record<string, unknown>;
    const email =
      privateSnap.exists() && typeof privateSnap.data().email === "string"
        ? String(privateSnap.data().email)
        : user.email || "";

    if (!privateSnap.exists() && user.email) {
      await setDoc(privateRef, {
        uid,
        email: user.email.slice(0, 200),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const profile: UserProfile = {
      uid,
      displayName: String(data.displayName || user.displayName || "MentoraX Learner"),
      photoURL: typeof data.photoURL === "string" ? data.photoURL : user.photoURL || "",
      learningLevel: (data.learningLevel as UserProfile["learningLevel"]) || "Undergraduate",
      preferredStyle: (data.preferredStyle as UserProfile["preferredStyle"]) || "Step-by-Step",
      explanationDepth: (data.explanationDepth as UserProfile["explanationDepth"]) || "Balanced",
      primaryGoal: typeof data.primaryGoal === "string" ? data.primaryGoal : "",
      preferredStream: (data.preferredStream as StreamId) || "science",
      interests: Array.isArray(data.interests) ? data.interests.map(String) : [],
      customInstructions:
        typeof data.customInstructions === "string" ? data.customInstructions : "",
      streakDays: Number(data.streakDays ?? 1),
      totalSessions: Number(data.totalSessions ?? 0),
      quizzesCompleted: Number(data.quizzesCompleted ?? 0),
      avgQuizScore: Number(data.avgQuizScore ?? 0),
    };

    return { profile, email };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath || privatePath);
  }
}

export async function saveUserProfilePreferences(
  uid: string,
  updates: Partial<UserProfile>
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const userRef = doc(db, "users", uid);
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (updates.displayName !== undefined) {
      payload.displayName = updates.displayName.trim().slice(0, 80) || "MentoraX Learner";
    }
    if (updates.learningLevel !== undefined) payload.learningLevel = updates.learningLevel;
    if (updates.preferredStyle !== undefined) payload.preferredStyle = updates.preferredStyle;
    if (updates.explanationDepth !== undefined) payload.explanationDepth = updates.explanationDepth;
    if (updates.preferredStream !== undefined) payload.preferredStream = updates.preferredStream;
    if (updates.primaryGoal !== undefined) payload.primaryGoal = updates.primaryGoal.trim().slice(0, 240);
    if (updates.interests !== undefined) payload.interests = sanitizeInterests(updates.interests);
    if (updates.customInstructions !== undefined) {
      payload.customInstructions = updates.customInstructions.trim().slice(0, 600);
    }
    if (updates.streakDays !== undefined) payload.streakDays = Math.max(0, Math.round(updates.streakDays));
    if (updates.totalSessions !== undefined) {
      payload.totalSessions = Math.max(0, Math.round(updates.totalSessions));
    }
    if (updates.quizzesCompleted !== undefined) {
      payload.quizzesCompleted = Math.max(0, Math.round(updates.quizzesCompleted));
    }
    if (updates.avgQuizScore !== undefined) {
      payload.avgQuizScore = Math.min(100, Math.max(0, Number(updates.avgQuizScore)));
    }

    await updateDoc(userRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// --- ChatGPT-Style Threads & Messages ---
export async function listChatThreads(uid: string): Promise<ChatThread[]> {
  const path = `users/${uid}/chats`;
  try {
    const q = query(
      collection(db, "users", uid, "chats"),
      where("ownerId", "==", uid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        const ts = data.updatedAt?.toDate ? data.updatedAt.toDate() : new Date(0);
        return {
          sortMs: ts.getTime(),
          thread: {
            id: d.id,
            ownerId: String(data.ownerId),
            title: String(data.title || "New Chat"),
            streamId: (data.streamId as StreamId) || "science",
            topicScope: typeof data.topicScope === "string" ? data.topicScope : "",
            useWebSearch: Boolean(data.useWebSearch),
            messageCount: Number(data.messageCount || 0),
            updatedAtLabel: ts.getTime()
              ? ts.toLocaleDateString("en-GB", { day: "2-digit", month: "short" })
              : "Today",
          },
        };
      })
      .sort((a, b) => b.sortMs - a.sortMs)
      .slice(0, 25)
      .map((item) => item.thread);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createChatThread(
  uid: string,
  title: string,
  streamId: StreamId,
  topicScope: string,
  useWebSearch: boolean
): Promise<ChatThread> {
  const chatId = makeDocId("chat");
  const path = `users/${uid}/chats/${chatId}`;
  try {
    const safeTitle = title.trim().slice(0, 140) || "New Conversation";
    const safeScope = topicScope.trim().slice(0, 200);
    await setDoc(doc(db, "users", uid, "chats", chatId), {
      ownerId: uid,
      title: safeTitle,
      streamId,
      ...(safeScope ? { topicScope: safeScope } : {}),
      useWebSearch,
      messageCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      id: chatId,
      ownerId: uid,
      title: safeTitle,
      streamId,
      topicScope: safeScope,
      useWebSearch,
      messageCount: 0,
      updatedAtLabel: new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short" }),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateChatThreadMeta(
  uid: string,
  chatId: string,
  updates: { title?: string; messageCount?: number; useWebSearch?: boolean }
): Promise<void> {
  const path = `users/${uid}/chats/${chatId}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.title !== undefined) payload.title = updates.title.trim().slice(0, 140) || "Conversation";
    if (updates.messageCount !== undefined) payload.messageCount = updates.messageCount;
    if (updates.useWebSearch !== undefined) payload.useWebSearch = updates.useWebSearch;
    await updateDoc(doc(db, "users", uid, "chats", chatId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteChatThread(uid: string, chatId: string): Promise<void> {
  const path = `users/${uid}/chats/${chatId}`;
  try {
    const msgSnap = await getDocs(
      query(
        collection(db, "users", uid, "chats", chatId, "messages"),
        where("ownerId", "==", uid),
        limit(100)
      )
    );
    const batch = writeBatch(db);
    msgSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, "users", uid, "chats", chatId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listChatMessages(uid: string, chatId: string): Promise<TutorMessage[]> {
  const path = `users/${uid}/chats/${chatId}/messages`;
  try {
    const q = query(
      collection(db, "users", uid, "chats", chatId, "messages"),
      where("ownerId", "==", uid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        const ts = data.createdAt?.toDate ? data.createdAt.toDate() : new Date();
        return {
          sortMs: ts.getTime(),
          msg: {
            id: d.id,
            role: (data.role === "assistant" ? "assistant" : "user") as TutorMessage["role"],
            content: String(data.content || ""),
            mode: (data.mode as TutorMode) || "direct",
            citations: Array.isArray(data.citations) ? (data.citations as CitationLink[]) : undefined,
            timestamp: ts.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          },
        };
      })
      .sort((a, b) => a.sortMs - b.sortMs)
      .map((item) => item.msg);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addChatMessage(
  uid: string,
  chatId: string,
  msg: Omit<TutorMessage, "id" | "timestamp">
): Promise<TutorMessage> {
  const msgId = makeDocId("msg");
  const path = `users/${uid}/chats/${chatId}/messages/${msgId}`;
  try {
    const cleanCitations = Array.isArray(msg.citations)
      ? msg.citations
          .filter((c) => c.url)
          .slice(0, 10)
          .map((c) => ({ url: c.url.slice(0, 400), title: (c.title || c.url).slice(0, 160) }))
      : [];

    await setDoc(doc(db, "users", uid, "chats", chatId, "messages", msgId), {
      ownerId: uid,
      role: msg.role,
      content: msg.content.slice(0, 40000),
      mode: msg.mode,
      ...(cleanCitations.length > 0 ? { citations: cleanCitations } : {}),
      createdAt: serverTimestamp(),
    });

    return {
      id: msgId,
      role: msg.role,
      content: msg.content,
      mode: msg.mode,
      citations: cleanCitations.length > 0 ? cleanCitations : undefined,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// --- Study History ---
export async function listHistoryEntries(uid: string): Promise<HistoryEntry[]> {
  const path = `users/${uid}/studyHistory`;
  try {
    const q = query(
      collection(db, "users", uid, "studyHistory"),
      where("ownerId", "==", uid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        const ts = data.createdAt?.toDate ? data.createdAt.toDate() : new Date();
        return {
          sortMs: ts.getTime(),
          entry: {
            id: d.id,
            title: String(data.title || "Study Session"),
            streamId: (data.streamId as StreamId) || "science",
            kind: (data.kind as HistoryEntry["kind"]) || "tutor",
            meta: String(data.meta || ""),
            scorePct: typeof data.scorePct === "number" ? data.scorePct : undefined,
            durationMinutes:
              typeof data.durationMinutes === "number" ? data.durationMinutes : undefined,
            createdAt: ts.toISOString(),
          },
        };
      })
      .sort((a, b) => b.sortMs - a.sortMs)
      .slice(0, 100)
      .map((item) => item.entry);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addHistoryEntry(
  uid: string,
  entry: Omit<HistoryEntry, "id" | "createdAt">
): Promise<HistoryEntry> {
  const entryId = makeDocId("hist");
  const path = `users/${uid}/studyHistory/${entryId}`;
  try {
    const cleanDuration =
      typeof entry.durationMinutes === "number" && Number.isFinite(entry.durationMinutes)
        ? Math.min(600, Math.max(0, Math.round(entry.durationMinutes)))
        : undefined;

    await setDoc(doc(db, "users", uid, "studyHistory", entryId), {
      ownerId: uid,
      title: entry.title.slice(0, 160),
      streamId: entry.streamId,
      kind: entry.kind,
      meta: entry.meta.slice(0, 160),
      ...(typeof entry.scorePct === "number" ? { scorePct: entry.scorePct } : {}),
      ...(cleanDuration !== undefined ? { durationMinutes: cleanDuration } : {}),
      createdAt: serverTimestamp(),
    });
    return {
      ...entry,
      ...(cleanDuration !== undefined ? { durationMinutes: cleanDuration } : {}),
      id: entryId,
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// --- Prompt Bookmarks ---
export async function listBookmarks(uid: string): Promise<BookmarkRecord[]> {
  const path = `users/${uid}/bookmarks`;
  try {
    const q = query(
      collection(db, "users", uid, "bookmarks"),
      where("ownerId", "==", uid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        const ts = data.createdAt?.toDate ? data.createdAt.toDate() : new Date(0);
        return {
          sortMs: ts.getTime(),
          bm: {
            id: d.id,
            promptText: String(data.promptText || ""),
            streamId: (data.streamId as StreamId) || "science",
          },
        };
      })
      .sort((a, b) => b.sortMs - a.sortMs)
      .slice(0, 30)
      .map((item) => item.bm);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addBookmark(
  uid: string,
  promptText: string,
  streamId: StreamId
): Promise<BookmarkRecord> {
  const bmId = makeDocId("bm");
  const path = `users/${uid}/bookmarks/${bmId}`;
  try {
    const clean = promptText.trim().slice(0, 500);
    await setDoc(doc(db, "users", uid, "bookmarks", bmId), {
      ownerId: uid,
      promptText: clean,
      streamId,
      createdAt: serverTimestamp(),
    });
    return { id: bmId, promptText: clean, streamId };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeBookmark(uid: string, bookmarkId: string): Promise<void> {
  const path = `users/${uid}/bookmarks/${bookmarkId}`;
  try {
    await deleteDoc(doc(db, "users", uid, "bookmarks", bookmarkId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
