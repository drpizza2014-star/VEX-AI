import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Check,
  History,
  MessageSquare,
  Search,
  Send,
  ShieldCheck,
  UserCheck,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import {
  MAX_DM_LENGTH,
  MESSAGES_PER_PAGE,
  POLL_SECONDS,
  isValidUsernameFormat,
} from '../config/socialConfig.ts';
import { apiUrl } from '../lib/runtimeOrigin.ts';
import type {
  AuthUser,
  DirectMessage,
  FriendProfileSummary,
  FriendRelationshipView,
} from '../types/crust.ts';

interface FriendWithUnread extends FriendRelationshipView {
  unreadCount: number;
}

interface FriendsViewProps {
  currentUser: AuthUser | null;
  authToken?: string | null;
  initialFriendId?: string | null;
  onUserUpdated?: (next: AuthUser) => void;
  onOpenAuth: (mode?: 'signup' | 'login') => void;
  onNotificationsSynced?: () => void;
}

export function FriendsView({
  currentUser,
  authToken = null,
  initialFriendId = null,
  onUserUpdated,
  onOpenAuth,
  onNotificationsSynced,
}: FriendsViewProps) {
  const [usernameInput, setUsernameInput] = useState(currentUser?.username ?? '');
  const [usernameSaving, setUsernameSaving] = useState(false);
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [usernameNotice, setUsernameNotice] = useState<string | null>(null);

  const [friends, setFriends] = useState<FriendWithUnread[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<FriendRelationshipView[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<FriendRelationshipView[]>([]);
  const [blockedUsers, setBlockedUsers] = useState<FriendRelationshipView[]>([]);
  const [maxRequestsPerDay, setMaxRequestsPerDay] = useState(20);
  const [pollSeconds, setPollSeconds] = useState(POLL_SECONDS);
  const [loadingFriends, setLoadingFriends] = useState(false);
  const [friendsError, setFriendsError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<FriendProfileSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [socialNotice, setSocialNotice] = useState<string | null>(null);
  const [socialError, setSocialError] = useState<string | null>(null);

  const [selectedFriendId, setSelectedFriendId] = useState<string | null>(initialFriendId);
  const [dmFriend, setDmFriend] = useState<FriendProfileSummary | null>(null);
  const [dmMessages, setDmMessages] = useState<DirectMessage[]>([]);
  const [dmHasMore, setDmHasMore] = useState(false);
  const [dmLoading, setDmLoading] = useState(false);
  const [dmLoadingOlder, setDmLoadingOlder] = useState(false);
  const [dmError, setDmError] = useState<string | null>(null);
  const [dmDraft, setDmDraft] = useState('');
  const [dmSending, setDmSending] = useState(false);

  const dmEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setUsernameInput(currentUser?.username ?? '');
  }, [currentUser?.username]);

  useEffect(() => {
    if (initialFriendId) {
      setSelectedFriendId(initialFriendId);
    }
  }, [initialFriendId]);

  const buildAuthHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = {};
    if (authToken) {
      headers.Authorization = `Bearer ${authToken}`;
    }
    return headers;
  }, [authToken]);

  const loadFriendsData = useCallback(async () => {
    if (!currentUser) return;
    setLoadingFriends(true);
    try {
      const res = await fetch(apiUrl('/api/friends'), {
        credentials: 'include',
        headers: buildAuthHeaders(),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        friends?: FriendWithUnread[];
        incomingRequests?: FriendRelationshipView[];
        outgoingRequests?: FriendRelationshipView[];
        blockedUsers?: FriendRelationshipView[];
        maxRequestsPerDay?: number;
        pollSeconds?: number;
      };
      if (!res.ok || !data.ok) {
        setFriendsError(data.error || 'Could not load friends.');
        return;
      }
      setFriendsError(null);
      setFriends(data.friends ?? []);
      setIncomingRequests(data.incomingRequests ?? []);
      setOutgoingRequests(data.outgoingRequests ?? []);
      setBlockedUsers(data.blockedUsers ?? []);
      if (typeof data.maxRequestsPerDay === 'number') setMaxRequestsPerDay(data.maxRequestsPerDay);
      if (typeof data.pollSeconds === 'number') setPollSeconds(data.pollSeconds);
    } catch {
      setFriendsError('Network error while loading friends.');
    } finally {
      setLoadingFriends(false);
    }
  }, [currentUser, buildAuthHeaders]);

  const loadDmPage = useCallback(
    async (friendId: string, beforeId?: string) => {
      if (!currentUser || !friendId) return;
      if (beforeId) {
        setDmLoadingOlder(true);
      } else {
        setDmLoading(true);
      }
      try {
        const params = new URLSearchParams({ limit: String(MESSAGES_PER_PAGE) });
        if (beforeId) params.set('before', beforeId);
        const res = await fetch(
          apiUrl(`/api/dms/${encodeURIComponent(friendId)}?${params.toString()}`),
          {
            credentials: 'include',
            headers: buildAuthHeaders(),
          }
        );
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          friend?: FriendProfileSummary;
          messages?: DirectMessage[];
          hasMore?: boolean;
        };
        if (!res.ok || !data.ok) {
          setDmError(data.error || 'Could not load direct messages.');
          if (!beforeId) {
            setDmMessages([]);
          }
          return;
        }
        setDmError(null);
        if (data.friend) setDmFriend(data.friend);
        const incoming = data.messages ?? [];
        if (beforeId) {
          setDmMessages((prev) => {
            const seen = new Set(prev.map((m) => m.id));
            const older = incoming.filter((m) => !seen.has(m.id));
            return [...older, ...prev];
          });
          setDmHasMore(Boolean(data.hasMore));
        } else {
          setDmMessages(incoming);
          setDmHasMore(Boolean(data.hasMore));
          setFriends((prev) =>
            prev.map((f) => (f.otherUser.id === friendId ? { ...f, unreadCount: 0 } : f))
          );
          onNotificationsSynced?.();
        }
      } catch {
        setDmError('Network error while loading messages.');
      } finally {
        setDmLoading(false);
        setDmLoadingOlder(false);
      }
    },
    [currentUser, buildAuthHeaders, onNotificationsSynced]
  );

  // Initial load + periodic polling for live DM & request updates (cookie + Bearer resilient)
  useEffect(() => {
    if (!currentUser) return;
    void loadFriendsData();
    const interval = window.setInterval(() => {
      void loadFriendsData();
      if (selectedFriendId) {
        void loadDmPage(selectedFriendId);
      }
    }, Math.max(2, pollSeconds) * 1000);
    return () => window.clearInterval(interval);
  }, [currentUser?.id, pollSeconds, selectedFriendId, loadFriendsData, loadDmPage]);

  // SSE stream when cookies are available for near-instant updates
  useEffect(() => {
    if (!currentUser || typeof EventSource === 'undefined') return;
    let source: EventSource | null = null;
    try {
      source = new EventSource(apiUrl('/api/social/events'), { withCredentials: true });
      const refresh = () => {
        void loadFriendsData();
        if (selectedFriendId) {
          void loadDmPage(selectedFriendId);
        }
      };
      source.addEventListener('friend:update', refresh);
      source.addEventListener('dm:new', refresh);
      source.addEventListener('dm:read', refresh);
    } catch {
      source = null;
    }
    return () => {
      source?.close();
    };
  }, [currentUser?.id, selectedFriendId, loadFriendsData, loadDmPage]);

  useEffect(() => {
    if (selectedFriendId) {
      void loadDmPage(selectedFriendId);
    } else {
      setDmFriend(null);
      setDmMessages([]);
      setDmHasMore(false);
      setDmError(null);
    }
  }, [selectedFriendId, loadDmPage]);

  useEffect(() => {
    if (dmMessages.length > 0 && !dmLoadingOlder) {
      dmEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [dmMessages.length, dmLoadingOlder]);

  const handleSaveUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    setUsernameError(null);
    setUsernameNotice(null);
    const cleaned = usernameInput.trim().toLowerCase().replace(/^@+/, '');
    if (!isValidUsernameFormat(cleaned)) {
      setUsernameError('Use 3–20 lowercase letters, numbers, or underscores only.');
      return;
    }
    setUsernameSaving(true);
    try {
      const res = await fetch(apiUrl('/api/auth/username'), {
        method: 'PUT',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...buildAuthHeaders(),
        },
        body: JSON.stringify({ username: cleaned }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        user?: AuthUser;
      };
      if (!res.ok || !data.ok || !data.user) {
        setUsernameError(data.error || 'Could not update username.');
        return;
      }
      onUserUpdated?.(data.user);
      setUsernameInput(data.user.username);
      setUsernameNotice(`Username saved as @${data.user.username}.`);
    } catch {
      setUsernameError('Network error while saving username.');
    } finally {
      setUsernameSaving(false);
    }
  };

  const handleSearchUsers = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim().toLowerCase().replace(/^@+/, '');
    setSocialError(null);
    setSocialNotice(null);
    if (!q) {
      setSearchResults([]);
      setHasSearched(false);
      return;
    }
    setSearching(true);
    setHasSearched(true);
    try {
      const res = await fetch(apiUrl(`/api/friends/search?q=${encodeURIComponent(q)}`), {
        credentials: 'include',
        headers: buildAuthHeaders(),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        results?: FriendProfileSummary[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setSocialError(data.error || 'Search failed.');
        setSearchResults([]);
        return;
      }
      setSearchResults(data.results ?? []);
    } catch {
      setSocialError('Network error while searching users.');
    } finally {
      setSearching(false);
    }
  };

  const handleSendFriendRequest = async (targetUserId: string) => {
    setActionBusyId(targetUserId);
    setSocialError(null);
    setSocialNotice(null);
    try {
      const res = await fetch(apiUrl('/api/friends/request'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...buildAuthHeaders(),
        },
        body: JSON.stringify({ targetUserId }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        status?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setSocialError(data.error || 'Could not send friend request.');
        return;
      }
      setSocialNotice(
        data.status === 'accepted' ? 'Friend request accepted!' : 'Friend request sent.'
      );
      await loadFriendsData();
      if (searchQuery.trim()) {
        const refreshRes = await fetch(
          apiUrl(`/api/friends/search?q=${encodeURIComponent(searchQuery.trim())}`),
          { credentials: 'include', headers: buildAuthHeaders() }
        );
        const refreshJson = (await refreshRes.json().catch(() => ({}))) as {
          ok?: boolean;
          results?: FriendProfileSummary[];
        };
        if (refreshJson.ok) setSearchResults(refreshJson.results ?? []);
      }
    } catch {
      setSocialError('Network error while sending friend request.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleRespondRequest = async (
    requestId: string,
    action: 'accept' | 'decline' | 'cancel'
  ) => {
    setActionBusyId(requestId);
    setSocialError(null);
    setSocialNotice(null);
    try {
      const res = await fetch(
        apiUrl(`/api/friends/requests/${encodeURIComponent(requestId)}/respond`),
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...buildAuthHeaders(),
          },
          body: JSON.stringify({ action }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setSocialError(data.error || 'Could not update friend request.');
        return;
      }
      await loadFriendsData();
    } catch {
      setSocialError('Network error while updating friend request.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleRemoveFriend = async (targetUserId: string) => {
    setActionBusyId(targetUserId);
    setSocialError(null);
    setSocialNotice(null);
    try {
      const res = await fetch(apiUrl(`/api/friends/${encodeURIComponent(targetUserId)}`), {
        method: 'DELETE',
        credentials: 'include',
        headers: buildAuthHeaders(),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setSocialError(data.error || 'Could not remove friend.');
        return;
      }
      if (selectedFriendId === targetUserId) {
        setSelectedFriendId(null);
      }
      setSocialNotice('Friend removed.');
      await loadFriendsData();
    } catch {
      setSocialError('Network error while removing friend.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleBlockUser = async (targetUserId: string) => {
    setActionBusyId(targetUserId);
    setSocialError(null);
    setSocialNotice(null);
    try {
      const res = await fetch(apiUrl('/api/friends/block'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...buildAuthHeaders(),
        },
        body: JSON.stringify({ targetUserId }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setSocialError(data.error || 'Could not block user.');
        return;
      }
      if (selectedFriendId === targetUserId) {
        setSelectedFriendId(null);
      }
      setSearchResults((prev) => prev.filter((r) => r.id !== targetUserId));
      setSocialNotice('User blocked.');
      await loadFriendsData();
    } catch {
      setSocialError('Network error while blocking user.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleUnblockUser = async (targetUserId: string) => {
    setActionBusyId(targetUserId);
    setSocialError(null);
    setSocialNotice(null);
    try {
      const res = await fetch(
        apiUrl(`/api/friends/block/${encodeURIComponent(targetUserId)}`),
        {
          method: 'DELETE',
          credentials: 'include',
          headers: buildAuthHeaders(),
        }
      );
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setSocialError(data.error || 'Could not unblock user.');
        return;
      }
      setSocialNotice('User unblocked.');
      await loadFriendsData();
    } catch {
      setSocialError('Network error while unblocking user.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleSendDm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFriendId || dmSending) return;
    const content = dmDraft.trim();
    if (!content) return;
    setDmSending(true);
    setDmError(null);
    try {
      const res = await fetch(
        apiUrl(`/api/dms/${encodeURIComponent(selectedFriendId)}`),
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...buildAuthHeaders(),
          },
          body: JSON.stringify({ content }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        message?: DirectMessage;
      };
      if (!res.ok || !data.ok || !data.message) {
        setDmError(data.error || 'Could not send message.');
        return;
      }
      setDmDraft('');
      setDmMessages((prev) =>
        prev.some((m) => m.id === data.message!.id) ? prev : [...prev, data.message!]
      );
    } catch {
      setDmError('Network error while sending message.');
    } finally {
      setDmSending(false);
    }
  };

  if (!currentUser) {
    return (
      <main className="app-container pt-4 pb-24">
        <div className="rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#1B1B19] p-4 sm:p-6 space-y-3">
          <h1 className="font-display text-2xl font-semibold text-[#141413] dark:text-[#FAFAFA]">
            Friends &amp; Direct Messages
          </h1>
          <p className="text-base md:text-sm text-[#52525B] dark:text-[#A1A1AA]">
            Sign in to choose your unique @username, find friends, and exchange private direct messages without using AI tokens.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="min-h-[48px] md:min-h-[44px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#18181B] text-sm font-medium cursor-pointer"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth('signup')}
              className="min-h-[48px] md:min-h-[44px] px-4 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Create free account</span>
            </button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="app-container pt-4 pb-24 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#141413] dark:text-[#FAFAFA]">
            Friends &amp; Direct Messages
          </h1>
          <p className="mt-1 text-base md:text-sm text-[#52525B] dark:text-[#A1A1AA]">
            Add friends by @username and message accepted friends privately (0 AI tokens used).
          </p>
        </div>
        <div className="text-sm font-mono text-[#52525B] dark:text-[#A1A1AA]">
          Your handle: <strong className="text-[#141413] dark:text-[#FAFAFA]">@{currentUser.username}</strong>
        </div>
      </div>

      {/* Username Form */}
      <section className="rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#1B1B19] p-4 space-y-2">
        <form
          onSubmit={(e) => void handleSaveUsername(e)}
          className="flex flex-col sm:flex-row sm:items-end gap-3"
        >
          <div className="flex-1 min-w-0">
            <label
              htmlFor="friends-username-input"
              className="block text-sm font-semibold text-[#141413] dark:text-[#FAFAFA] mb-1"
            >
              Unique Username (3–20 lowercase letters, numbers, or underscores)
            </label>
            <div className="flex items-center rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#141413] px-4">
              <span className="text-base md:text-sm font-mono text-[#52525B] dark:text-[#A1A1AA] mr-1">@</span>
              <input
                id="friends-username-input"
                type="text"
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value.toLowerCase())}
                maxLength={20}
                placeholder="your_username"
                className="w-full min-h-[48px] md:min-h-[44px] bg-transparent text-base md:text-sm font-mono text-[#141413] dark:text-[#FAFAFA] focus:outline-none"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={usernameSaving}
            className="min-h-[48px] md:min-h-[44px] px-4 rounded-xl bg-[#141413] dark:bg-[#FAFAFA] text-[#FFFFFF] dark:text-[#141413] text-sm font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {usernameSaving ? 'Saving…' : 'Update username'}
          </button>
        </form>
        {usernameError && (
          <p role="alert" className="text-sm text-[#962B27] dark:text-[#F2B8B5]">
            {usernameError}
          </p>
        )}
        {usernameNotice && (
          <p role="status" className="text-sm text-[#C86A4B] dark:text-[#D97757]">
            {usernameNotice}
          </p>
        )}
      </section>

      {socialError && (
        <div
          role="alert"
          className="rounded-xl border border-[#962B27]/35 bg-[#962B27]/10 px-4 py-3 text-sm text-[#962B27] dark:text-[#F2B8B5]"
        >
          {socialError}
        </div>
      )}
      {socialNotice && (
        <div
          role="status"
          className="rounded-xl border border-[#D97757]/35 bg-[#D97757]/10 px-4 py-3 text-sm text-[#C86A4B] dark:text-[#D97757]"
        >
          {socialNotice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: Search, Requests, Friends & Blocked */}
        <div className="lg:col-span-5 space-y-5">
          {/* Search */}
          <section className="rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#1B1B19] p-4 space-y-3">
            <div>
              <h2 className="text-base md:text-sm font-semibold text-[#141413] dark:text-[#FAFAFA]">
                Find Friends
              </h2>
              <p className="text-sm text-[#52525B] dark:text-[#A1A1AA]">
                Search by exact @username (or partial match if allowed by their privacy settings). Limit: {maxRequestsPerDay} requests/day.
              </p>
            </div>
            <form onSubmit={(e) => void handleSearchUsers(e)} className="flex gap-2">
              <label htmlFor="friend-search-input" className="sr-only">
                Search by username
              </label>
              <input
                id="friend-search-input"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Enter @username"
                className="flex-1 min-w-0 min-h-[48px] md:min-h-[44px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#141413] text-base md:text-sm text-[#141413] dark:text-[#FAFAFA]"
              />
              <button
                type="submit"
                disabled={searching}
                className="min-h-[48px] md:min-h-[44px] px-4 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
              >
                <Search className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{searching ? 'Searching…' : 'Search'}</span>
              </button>
            </form>

            {hasSearched && (
              <div className="space-y-2 pt-1">
                {searchResults.length === 0 ? (
                  <p className="text-sm text-[#52525B] dark:text-[#A1A1AA]">
                    No matching accounts found (accounts with private search require an exact @username).
                  </p>
                ) : (
                  searchResults.map((user) => (
                    <div
                      key={user.id}
                      className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#141413] p-4 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-base md:text-sm font-medium text-[#141413] dark:text-[#FAFAFA] truncate">
                          {user.name}
                        </div>
                        <div className="text-sm font-mono text-[#52525B] dark:text-[#A1A1AA] truncate">
                          @{user.username}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {user.relationshipStatus === 'accepted' ? (
                          <button
                            type="button"
                            onClick={() => setSelectedFriendId(user.id)}
                            className="min-h-[48px] md:min-h-[36px] px-4 md:px-3 rounded-xl md:rounded-lg bg-[#141413] dark:bg-[#FAFAFA] text-[#FFFFFF] dark:text-[#141413] text-sm font-medium cursor-pointer"
                          >
                            Message
                          </button>
                        ) : user.relationshipStatus === 'pending' ? (
                          <span className="text-sm font-medium text-[#52525B] dark:text-[#A1A1AA] px-2">
                            {user.direction === 'outgoing' ? 'Sent' : 'Incoming'}
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={actionBusyId === user.id}
                            onClick={() => void handleSendFriendRequest(user.id)}
                            className="min-h-[48px] md:min-h-[36px] px-4 md:px-3 rounded-xl md:rounded-lg bg-[var(--accent-bg)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <UserPlus className="w-4 h-4" aria-hidden="true" />
                            <span>Add</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={actionBusyId === user.id}
                          onClick={() => void handleBlockUser(user.id)}
                          aria-label={`Block @${user.username}`}
                          title="Block user"
                          className="min-h-[48px] min-w-[48px] md:min-h-[36px] md:min-w-[36px] rounded-xl md:rounded-lg border border-[#E4E4E7] dark:border-[#27272A] flex items-center justify-center text-[#962B27] dark:text-[#F2B8B5] hover:bg-[#962B27]/10 cursor-pointer disabled:opacity-50"
                        >
                          <Ban className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </section>

          {/* Pending Requests */}
          {(incomingRequests.length > 0 || outgoingRequests.length > 0) && (
            <section className="rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#1B1B19] p-4 space-y-3">
              <h2 className="text-base md:text-sm font-semibold text-[#141413] dark:text-[#FAFAFA]">
                Friend Requests
              </h2>
              {incomingRequests.map((reqItem) => (
                <div
                  key={reqItem.id}
                  className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#141413] p-4 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-base md:text-sm font-medium text-[#141413] dark:text-[#FAFAFA] truncate">
                      {reqItem.otherUser.name}
                    </div>
                    <div className="text-sm font-mono text-[#52525B] dark:text-[#A1A1AA]">
                      @{reqItem.otherUser.username} · Wants to connect
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={actionBusyId === reqItem.id}
                      onClick={() => void handleRespondRequest(reqItem.id, 'accept')}
                      className="min-h-[48px] md:min-h-[36px] px-4 md:px-3 rounded-xl md:rounded-lg bg-[#D97757] hover:bg-[#C86A4B] text-[#141413] text-sm font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Check className="w-4 h-4" aria-hidden="true" />
                      <span>Accept</span>
                    </button>
                    <button
                      type="button"
                      disabled={actionBusyId === reqItem.id}
                      onClick={() => void handleRespondRequest(reqItem.id, 'decline')}
                      className="min-h-[48px] md:min-h-[36px] px-4 md:px-3 rounded-xl md:rounded-lg border border-[#E4E4E7] dark:border-[#27272A] text-sm font-medium cursor-pointer disabled:opacity-50"
                    >
                      Decline
                    </button>
                    <button
                      type="button"
                      disabled={actionBusyId === reqItem.otherUser.id}
                      onClick={() => void handleBlockUser(reqItem.otherUser.id)}
                      aria-label={`Block @${reqItem.otherUser.username}`}
                      className="min-h-[48px] min-w-[48px] md:min-h-[36px] md:min-w-[36px] rounded-xl md:rounded-lg border border-[#E4E4E7] dark:border-[#27272A] flex items-center justify-center text-[#962B27] dark:text-[#F2B8B5] cursor-pointer"
                    >
                      <Ban className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}

              {outgoingRequests.map((reqItem) => (
                <div
                  key={reqItem.id}
                  className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#141413] p-4 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-base md:text-sm font-medium text-[#141413] dark:text-[#FAFAFA] truncate">
                      {reqItem.otherUser.name}
                    </div>
                    <div className="text-sm font-mono text-[#52525B] dark:text-[#A1A1AA]">
                      @{reqItem.otherUser.username} · Pending
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={actionBusyId === reqItem.id}
                    onClick={() => void handleRespondRequest(reqItem.id, 'cancel')}
                    className="min-h-[48px] md:min-h-[36px] px-4 md:px-3 rounded-xl md:rounded-lg border border-[#E4E4E7] dark:border-[#27272A] text-sm font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                    <span>Cancel</span>
                  </button>
                </div>
              ))}
            </section>
          )}

          {/* Accepted Friends */}
          <section className="rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#1B1B19] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base md:text-sm font-semibold text-[#141413] dark:text-[#FAFAFA]">
                Friends ({friends.length})
              </h2>
              {loadingFriends && friends.length === 0 && (
                <span className="text-sm text-[#52525B] dark:text-[#A1A1AA]">Loading…</span>
              )}
            </div>
            {friendsError && (
              <p role="alert" className="text-sm text-[#962B27] dark:text-[#F2B8B5]">
                {friendsError}
              </p>
            )}

            {friends.length === 0 ? (
              <p className="text-sm text-[#52525B] dark:text-[#A1A1AA]">
                You haven&apos;t added any friends yet. Search by @username above to send an invite.
              </p>
            ) : (
              <div className="space-y-2">
                {friends.map((item) => {
                  const isSelected = selectedFriendId === item.otherUser.id;
                  return (
                    <div
                      key={item.id}
                      className={`rounded-xl border p-4 flex items-center justify-between gap-2 ${
                        isSelected
                          ? 'border-[var(--accent-text)] bg-[var(--accent-tint)]'
                          : 'border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#141413]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedFriendId(item.otherUser.id)}
                        className="min-w-0 min-h-[48px] md:min-h-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-base md:text-sm font-medium text-[#141413] dark:text-[#FAFAFA] truncate">
                            {item.otherUser.name}
                          </span>
                          {item.unreadCount > 0 && (
                            <span className="font-mono text-sm md:text-xs font-semibold tabular-nums text-[var(--accent-text)]">
                              ({item.unreadCount} new)
                            </span>
                          )}
                        </div>
                        <div className="text-sm font-mono text-[#52525B] dark:text-[#A1A1AA] truncate">
                          @{item.otherUser.username}
                          {item.otherUser.isOnline === true
                            ? ' · Online'
                            : item.otherUser.isOnline === false
                            ? ' · Offline'
                            : ''}
                        </div>
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setSelectedFriendId(item.otherUser.id)}
                          aria-label={`Message @${item.otherUser.username}`}
                          className="min-h-[48px] md:min-h-[36px] px-4 md:px-3 rounded-xl md:rounded-lg border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#1B1B19] text-sm font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <MessageSquare className="w-4 h-4" aria-hidden="true" />
                          <span>Chat</span>
                        </button>
                        <button
                          type="button"
                          disabled={actionBusyId === item.otherUser.id}
                          onClick={() => void handleRemoveFriend(item.otherUser.id)}
                          aria-label={`Remove @${item.otherUser.username}`}
                          title="Remove friend"
                          className="min-h-[48px] min-w-[48px] md:min-h-[36px] md:min-w-[36px] rounded-xl md:rounded-lg border border-[#E4E4E7] dark:border-[#27272A] flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#141413] cursor-pointer"
                        >
                          <UserMinus className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={actionBusyId === item.otherUser.id}
                          onClick={() => void handleBlockUser(item.otherUser.id)}
                          aria-label={`Block @${item.otherUser.username}`}
                          title="Block user"
                          className="min-h-[48px] min-w-[48px] md:min-h-[36px] md:min-w-[36px] rounded-xl md:rounded-lg border border-[#E4E4E7] dark:border-[#27272A] flex items-center justify-center text-[#962B27] dark:text-[#F2B8B5] cursor-pointer"
                        >
                          <Ban className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Blocked Users */}
          {blockedUsers.length > 0 && (
            <section className="rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#1B1B19] p-4 space-y-2.5">
              <h2 className="text-base md:text-sm font-semibold text-[#141413] dark:text-[#FAFAFA]">
                Blocked Users ({blockedUsers.length})
              </h2>
              {blockedUsers.map((blk) => (
                <div
                  key={blk.id}
                  className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#141413] px-4 py-2.5 flex items-center justify-between gap-2 text-sm"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-[#141413] dark:text-[#FAFAFA]">
                      {blk.otherUser.name}
                    </span>{' '}
                    <span className="font-mono text-[#52525B] dark:text-[#A1A1AA]">
                      @{blk.otherUser.username}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={actionBusyId === blk.otherUser.id}
                    onClick={() => void handleUnblockUser(blk.otherUser.id)}
                    className="min-h-[48px] md:min-h-[36px] px-4 md:px-3 rounded-lg border border-[#E4E4E7] dark:border-[#27272A] font-medium inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    <span>Unblock</span>
                  </button>
                </div>
              ))}
            </section>
          )}
        </div>

        {/* Right Column: 1:1 Direct Message Channel */}
        <section
          aria-label="Direct message channel"
          className="lg:col-span-7 rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#1B1B19] flex flex-col min-h-[460px] max-h-[680px]"
        >
          {!selectedFriendId ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-8 text-center space-y-2">
              <UserCheck className="w-7 h-7 text-[var(--accent-text)]" aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold text-[#141413] dark:text-[#FAFAFA]">
                Select a friend to message
              </h2>
              <p className="text-sm text-[#52525B] dark:text-[#A1A1AA] md:max-w-[44ch]">
                Direct messages are private 1-on-1 channels with accepted friends and never use AI tokens.
              </p>
            </div>
          ) : (
            <>
              <div className="px-4 py-3 border-b border-[#E4E4E7] dark:border-[#27272A] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedFriendId(null)}
                    aria-label="Back to friends list"
                    className="lg:hidden min-h-[48px] min-w-[48px] md:min-h-[36px] md:min-w-[36px] rounded-lg flex items-center justify-center hover:bg-[#E4E4E7] dark:hover:bg-[#18181B] cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <div className="min-w-0">
                    <div className="text-base md:text-sm font-semibold text-[#141413] dark:text-[#FAFAFA] truncate">
                      {dmFriend?.name || 'Direct Message'}
                    </div>
                    <div className="text-sm font-mono text-[#52525B] dark:text-[#A1A1AA] truncate">
                      {dmFriend ? `@${dmFriend.username}` : ''} · 0 AI tokens used
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {dmHasMore && dmMessages[0] && (
                  <div className="flex justify-center">
                    <button
                      type="button"
                      disabled={dmLoadingOlder}
                      onClick={() => void loadDmPage(selectedFriendId, dmMessages[0].id)}
                      className="min-h-[48px] md:min-h-[36px] px-4 md:px-3 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#141413] text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <History className="w-4 h-4" aria-hidden="true" />
                      <span>{dmLoadingOlder ? 'Loading…' : 'Load older messages'}</span>
                    </button>
                  </div>
                )}

                {dmLoading && dmMessages.length === 0 ? (
                  <p className="text-base md:text-sm text-[#52525B] dark:text-[#A1A1AA]">Loading messages…</p>
                ) : dmError ? (
                  <p role="alert" className="text-base md:text-sm text-[#962B27] dark:text-[#F2B8B5]">
                    {dmError}
                  </p>
                ) : dmMessages.length === 0 ? (
                  <p className="text-base md:text-sm text-[#52525B] dark:text-[#A1A1AA]">
                    No messages yet. Say hello to start the conversation.
                  </p>
                ) : (
                  dmMessages.map((msg) => {
                    const isMine = msg.senderId === currentUser.id;
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`w-fit max-w-full md:max-w-[82%] rounded-2xl p-4 md:px-4 md:py-2.5 text-base md:text-sm leading-[1.45] whitespace-pre-wrap break-words ${
                            isMine
                              ? 'bg-[var(--accent-bg)] text-[var(--accent-fg)]'
                              : 'bg-[#F4F4F5] dark:bg-[#18181B] text-[#141413] dark:text-[#FAFAFA]'
                          }`}
                        >
                          {msg.content}
                        </div>
                        <span className="mt-1 text-sm md:text-xs tabular-nums text-[#52525B] dark:text-[#A1A1AA]">
                          {new Date(msg.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                          {isMine && msg.readAt ? ' · Read' : ''}
                        </span>
                      </div>
                    );
                  })
                )}
                <div ref={dmEndRef} />
              </div>

              <form
                onSubmit={(e) => void handleSendDm(e)}
                className="p-4 md:p-3 border-t border-[#E4E4E7] dark:border-[#27272A] flex items-center gap-3 sm:gap-2"
              >
                <label htmlFor="dm-composer-input" className="sr-only">
                  Direct message input
                </label>
                <input
                  id="dm-composer-input"
                  type="text"
                  maxLength={MAX_DM_LENGTH}
                  value={dmDraft}
                  onChange={(e) => setDmDraft(e.target.value)}
                  placeholder="Write a direct message…"
                  className="flex-1 min-w-0 min-h-[48px] md:min-h-[44px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#141413] text-base md:text-sm text-[#141413] dark:text-[#FAFAFA]"
                />
                <button
                  type="submit"
                  disabled={!dmDraft.trim() || dmSending}
                  aria-label="Send direct message"
                  className="min-h-[48px] md:min-h-[44px] px-4 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 shrink-0"
                >
                  <Send className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Send</span>
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
