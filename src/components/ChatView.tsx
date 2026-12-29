import React, { useEffect, useState, useRef, useMemo } from 'react';
import {
  Paperclip,
  Send,
  Search,
  Smile,
  Mic,
  Square,
  Pin,
  Reply,
  Copy,
  Trash2,
  Edit3,
  Forward,
  Download,
  ExternalLink,
  Plus,
  Users,
  BarChart3,
  X,
  Check,
  Images,
  MessageCircle,
  Loader2,
  Archive,
  VolumeX,
  ArrowLeft,
  CheckCheck,
} from 'lucide-react';
import {
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  getDocs,
  onSnapshot,
  query,
  orderBy,
  where,
  limit,
  setDoc,
} from '../lib/firestoreBridge.ts';
import { db } from '../lib/firebase.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { wsClient } from '../lib/wsClient.ts';
import { formatBytes, formatClockTime, formatRelativeTime, isSafeMediaUrl } from '../lib/files.ts';
import { uploadFileWithProgress, triggerSingleDownload } from '../lib/uploadClient.ts';
import { UserAvatar, FileKindIcon, SafeMediaImage } from './BrandMark.tsx';
import { UploadSourceModal } from './UploadSourceModal.tsx';
import { PhotoZoomModal, type ZoomPhotoItem } from './PhotoZoomModal.tsx';
import {
  EmojiStickerPicker,
  StickerBubble,
  parseStickerMessage,
  formatStickerPreview,
  type StickerDef,
} from './EmojiStickerPicker.tsx';
import type {
  ChatMessage,
  Conversation,
  Group,
  UserProfile,
  Poll,
  MessageAttachment,
} from '../types/index.ts';

interface ChatViewProps {
  mode: 'dm' | 'group';
}

export function ChatView({ mode }: ChatViewProps) {
  const { firebaseUser, profile, isAdmin, settings, onlineUids } = useAuth();
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [showMobileList, setShowMobileList] = useState(true);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [polls, setPolls] = useState<Poll[]>([]);
  const [msgText, setMsgText] = useState('');
  const [msgSearch, setMsgSearch] = useState('');
  const [showMsgSearch, setShowMsgSearch] = useState(false);
  const [roomSearch, setRoomSearch] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [forwardingMsg, setForwardingMsg] = useState<ChatMessage | null>(null);
  const [typingUsers, setTypingUsers] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<string | null>(null);

  // Voice recording
  const [recording, setRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // Modals for group creation, poll creation, group media drawer, new DM
  const [showNewGroupModal, setShowNewGroupModal] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [showNewPollModal, setShowNewPollModal] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptionsText, setPollOptionsText] = useState('Banasura Sagar\nChembra Peak\nSoochipara Falls');
  const [showGroupMedia, setShowGroupMedia] = useState(false);
  const [showNewDmPicker, setShowNewDmPicker] = useState(false);
  const [sending, setSending] = useState(false);
  const [zoomViewer, setZoomViewer] = useState<{ items: ZoomPhotoItem[]; index: number } | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = (text: string) => {
    setToast(text);
    setTimeout(() => setToast((prev) => (prev === text ? null : prev)), 2600);
  };

  // Reset active room when mode changes
  useEffect(() => {
    setSelectedRoomId(null);
    setShowMobileList(true);
    setMessages([]);
    setPolls([]);
    setReplyTo(null);
    setEditingMsg(null);
  }, [mode]);

  // Load members roster
  useEffect(() => {
    if (!firebaseUser) return;
    getDocs(query(collection(db, 'users'), where('status', 'in', ['active', 'inactive']), limit(100)))
      .then((snap) => setMembers(snap.docs.map((d) => d.data() as UserProfile)))
      .catch(() => {});
  }, [firebaseUser]);

  // Subscribe to conversations (DM) or groups
  useEffect(() => {
    if (!firebaseUser) return;
    if (mode === 'dm') {
      const q = query(
        collection(db, 'conversations'),
        where('participantIds', 'array-contains', firebaseUser.uid),
        limit(40),
      );
      return onSnapshot(
        q,
        (snap) => {
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Conversation, 'id'>) }))
            .sort((a, b) => (b.lastMessageAt || b.createdAt || '').localeCompare(a.lastMessageAt || a.createdAt || ''));
          setConversations(list);
        },
        () => {},
      );
    } else {
      const q = query(collection(db, 'groups'), where('memberCount', '>=', 0), limit(40));
      return onSnapshot(
        q,
        (snap) => {
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Group, 'id'>) }))
            .sort((a, b) => (b.lastMessageAt || b.createdAt || '').localeCompare(a.lastMessageAt || a.createdAt || ''));
          setGroups(list);
        },
        () => {},
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firebaseUser, mode]);

  // Subscribe to active room messages & group polls + mark incoming messages delivered & read
  useEffect(() => {
    if (!firebaseUser || !selectedRoomId) return;
    const roomPath = mode === 'dm' ? `conversations/${selectedRoomId}` : `groups/${selectedRoomId}`;
    const q = query(collection(db, roomPath, 'messages'), orderBy('createdAt', 'asc'), limit(150));
    const unsubMsgs = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) }));
        setMessages(list);
        setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);

        // Mark incoming messages as delivered & read by current user
        const myUid = firebaseUser.uid;
        list.forEach((m) => {
          if (m.senderId === myUid) return;
          const del = Array.isArray(m.deliveredTo) ? m.deliveredTo : [];
          const rd = Array.isArray(m.readBy) ? m.readBy : [];
          if (!del.includes(myUid) || !rd.includes(myUid)) {
            const nextDel = del.includes(myUid) ? del : [...del, myUid];
            const nextRd = rd.includes(myUid) ? rd : [...rd, myUid];
            updateDoc(doc(db, roomPath, 'messages', m.id), {
              deliveredTo: nextDel,
              readBy: nextRd,
            }).catch(() => {});
          }
        });
      },
      () => {},
    );

    let unsubPolls = () => {};
    if (mode === 'group') {
      const pq = query(collection(db, roomPath, 'polls'), orderBy('createdAt', 'desc'), limit(20));
      unsubPolls = onSnapshot(
        pq,
        (snap) => setPolls(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Poll, 'id'>) }))),
        () => {},
      );
    }

    return () => {
      unsubMsgs();
      unsubPolls();
    };
  }, [firebaseUser, selectedRoomId, mode]);

  // Clear unread badge on the active room whenever opened or receiving new message while open
  useEffect(() => {
    if (!firebaseUser || !selectedRoomId) return;
    const room = mode === 'dm'
      ? conversations.find((c) => c.id === selectedRoomId)
      : groups.find((g) => g.id === selectedRoomId);
    const myUnread = room?.unreadCounts?.[firebaseUser.uid] || 0;
    if (room && myUnread > 0) {
      const roomPath = mode === 'dm' ? `conversations/${selectedRoomId}` : `groups/${selectedRoomId}`;
      const nextUnread = { ...(room.unreadCounts || {}), [firebaseUser.uid]: 0 };
      updateDoc(doc(db, roomPath), { unreadCounts: nextUnread }).catch(() => {});
    }
  }, [firebaseUser, selectedRoomId, mode, conversations, groups]);

  // Subscribe to WebSocket typing indicators
  useEffect(() => {
    return wsClient.subscribe((ev) => {
      if (ev.type === 'typing' && ev.roomType === mode && ev.roomId === selectedRoomId && ev.uid !== firebaseUser?.uid) {
        setTypingUsers((prev) => {
          const next = { ...prev };
          if (ev.isTyping) next[ev.uid] = ev.name;
          else delete next[ev.uid];
          return next;
        });
      }
    });
  }, [mode, selectedRoomId, firebaseUser?.uid]);

  const activeGroup = useMemo(() => groups.find((g) => g.id === selectedRoomId) || null, [groups, selectedRoomId]);
  const activeConv = useMemo(() => conversations.find((c) => c.id === selectedRoomId) || null, [conversations, selectedRoomId]);

  const getOtherMember = (conv: Conversation): UserProfile | undefined => {
    const otherId = conv.participantIds.find((id) => id !== firebaseUser?.uid);
    return members.find((m) => m.uid === otherId);
  };

  const emitTyping = (isTyping: boolean) => {
    if (!selectedRoomId) return;
    wsClient.send({ type: 'typing', roomType: mode, roomId: selectedRoomId, isTyping });
  };

  const handleStartDm = async (target: UserProfile) => {
    if (!firebaseUser) return;
    const pair = [firebaseUser.uid, target.uid].sort();
    const convId = `dm_${pair[0].slice(0, 12)}_${pair[1].slice(0, 12)}`;
    const existing = conversations.find((c) => c.id === convId || (c.participantIds.includes(target.uid) && c.participantIds.includes(firebaseUser.uid)));
    if (existing) {
      setSelectedRoomId(existing.id);
    } else {
      await setDoc(doc(db, 'conversations', convId), {
        participantIds: pair,
        lastMessageText: '',
        lastMessageAt: new Date().toISOString(),
        lastSenderId: firebaseUser.uid,
        archivedBy: [],
        mutedBy: [],
        createdAt: new Date().toISOString(),
      });
      setSelectedRoomId(convId);
    }
    setShowNewDmPicker(false);
    setShowMobileList(false);
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim() || !firebaseUser || !profile) return;
    const now = new Date().toISOString();
    const ref = await addDoc(collection(db, 'groups'), {
      name: newGroupName.trim().slice(0, 100),
      description: newGroupDesc.trim().slice(0, 400),
      photoURL: '',
      isMainGroup: false,
      pinnedMessage: '',
      createdBy: firebaseUser.uid,
      lastMessageText: 'Group created',
      lastMessageAt: now,
      memberCount: 1,
      createdAt: now,
    });
    await setDoc(doc(db, 'groups', ref.id, 'members', firebaseUser.uid), {
      uid: firebaseUser.uid,
      displayName: profile.displayName,
      role: 'admin',
      muted: false,
      joinedAt: now,
    });
    setNewGroupName('');
    setNewGroupDesc('');
    setShowNewGroupModal(false);
    setSelectedRoomId(ref.id);
    setShowMobileList(false);
    notify('Group created');
  };

  const buildDeliveryAndUnread = (targetMode: 'dm' | 'group', roomId: string) => {
    const myUid = firebaseUser!.uid;
    const deliveredSet = new Set<string>([myUid]);
    const nextUnread: Record<string, number> = {};

    if (targetMode === 'dm') {
      const conv = conversations.find((c) => c.id === roomId);
      const prevUnread = conv?.unreadCounts || {};
      const recipients = (conv?.participantIds || []).filter((id) => id !== myUid);
      recipients.forEach((rid) => {
        if (onlineUids.has(rid)) deliveredSet.add(rid);
        nextUnread[rid] = (prevUnread[rid] || 0) + 1;
      });
      nextUnread[myUid] = 0;
    } else {
      const grp = groups.find((g) => g.id === roomId);
      const prevUnread = grp?.unreadCounts || {};
      Object.assign(nextUnread, prevUnread);
      members.forEach((m) => {
        if (m.uid === myUid) return;
        if (onlineUids.has(m.uid)) deliveredSet.add(m.uid);
        nextUnread[m.uid] = (prevUnread[m.uid] || 0) + 1;
      });
      nextUnread[myUid] = 0;
    }

    return {
      deliveredTo: Array.from(deliveredSet),
      readBy: [myUid],
      unreadCounts: nextUnread,
    };
  };

  const renderMessageTick = (msg: ChatMessage, targetMode: 'dm' | 'group', conv?: Conversation | null) => {
    const myUid = firebaseUser?.uid;
    if (!myUid) return null;
    const rd = Array.isArray(msg.readBy) ? msg.readBy : [];
    const del = Array.isArray(msg.deliveredTo) ? msg.deliveredTo : [];

    if (targetMode === 'dm') {
      const otherId = conv?.participantIds.find((id) => id !== myUid);
      const isRead = Boolean(otherId && rd.includes(otherId));
      const isDelivered = Boolean(otherId && (del.includes(otherId) || onlineUids.has(otherId)));
      if (isRead) {
        return (
          <span title="Seen" className="inline-flex">
            <CheckCheck className="w-3.5 h-3.5 text-sky-500" />
          </span>
        );
      }
      if (isDelivered) {
        return (
          <span title="Delivered" className="inline-flex">
            <CheckCheck className="w-3.5 h-3.5 text-slate-400" />
          </span>
        );
      }
      return (
        <span title="Sent" className="inline-flex">
          <Check className="w-3.5 h-3.5 text-slate-400" />
        </span>
      );
    }

    const otherReaders = rd.filter((id) => id !== myUid);
    const otherDelivered = del.filter((id) => id !== myUid);
    const anyOtherOnline = Array.from(onlineUids).some((id) => id !== myUid);
    if (otherReaders.length > 0) {
      return (
        <span title={`Seen by ${otherReaders.length}`} className="inline-flex items-center gap-0.5">
          <CheckCheck className="w-3.5 h-3.5 text-sky-500" />
        </span>
      );
    }
    if (otherDelivered.length > 0 || anyOtherOnline) {
      return (
        <span title="Delivered" className="inline-flex">
          <CheckCheck className="w-3.5 h-3.5 text-slate-400" />
        </span>
      );
    }
    return (
      <span title="Sent" className="inline-flex">
        <Check className="w-3.5 h-3.5 text-slate-400" />
      </span>
    );
  };

  const handleSendText = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!msgText.trim() || !selectedRoomId || !firebaseUser || !profile) return;
    const text = msgText.trim().slice(0, 4000);
    const roomPath = mode === 'dm' ? `conversations/${selectedRoomId}` : `groups/${selectedRoomId}`;
    setSending(true);
    emitTyping(false);

    try {
      const now = new Date().toISOString();
      if (editingMsg) {
        await updateDoc(doc(db, roomPath, 'messages', editingMsg.id), {
          text,
          edited: true,
          updatedAt: now,
        });
        setEditingMsg(null);
      } else {
        const { deliveredTo, readBy, unreadCounts } = buildDeliveryAndUnread(mode, selectedRoomId);
        await addDoc(collection(db, roomPath, 'messages'), {
          senderId: firebaseUser.uid,
          senderName: profile.displayName,
          senderPhoto: profile.photoURL || '',
          text,
          mediaType: 'none',
          replyToId: replyTo?.id || '',
          replyToText: replyTo?.text?.slice(0, 160) || '',
          deleted: false,
          reactions: {},
          deliveredTo,
          readBy,
          createdAt: now,
        });
        await updateDoc(doc(db, roomPath), {
          lastMessageText: text.slice(0, 120),
          lastMessageAt: now,
          lastSenderId: firebaseUser.uid,
          lastSenderName: profile.displayName,
          unreadCounts,
        });
        wsClient.send({ type: 'message_ping', roomType: mode, roomId: selectedRoomId, preview: text.slice(0, 80) });
      }
      setMsgText('');
      setReplyTo(null);
      setShowEmojiPicker(false);
    } finally {
      setSending(false);
    }
  };

  const handleSendSticker = async (sticker: StickerDef) => {
    if (!selectedRoomId || !firebaseUser || !profile) return;
    const roomPath = mode === 'dm' ? `conversations/${selectedRoomId}` : `groups/${selectedRoomId}`;
    const now = new Date().toISOString();
    const token = `[STICKER:${sticker.id}]`;
    const preview = formatStickerPreview(token);
    const { deliveredTo, readBy, unreadCounts } = buildDeliveryAndUnread(mode, selectedRoomId);
    setShowEmojiPicker(false);
    await addDoc(collection(db, roomPath, 'messages'), {
      senderId: firebaseUser.uid,
      senderName: profile.displayName,
      senderPhoto: profile.photoURL || '',
      text: token,
      mediaType: 'none',
      deleted: false,
      reactions: {},
      deliveredTo,
      readBy,
      createdAt: now,
    });
    await updateDoc(doc(db, roomPath), {
      lastMessageText: preview,
      lastMessageAt: now,
      lastSenderId: firebaseUser.uid,
      lastSenderName: profile.displayName,
      unreadCounts,
    });
    wsClient.send({ type: 'message_ping', roomType: mode, roomId: selectedRoomId, preview });
  };

  const handleSendAttachments = async (attachments: MessageAttachment[], caption: string) => {
    if (!selectedRoomId || !firebaseUser || !profile) return;
    const roomPath = mode === 'dm' ? `conversations/${selectedRoomId}` : `groups/${selectedRoomId}`;
    const first = attachments[0];
    const now = new Date().toISOString();
    const { deliveredTo, readBy, unreadCounts } = buildDeliveryAndUnread(mode, selectedRoomId);

    const mappedType: ChatMessage['mediaType'] =
      first?.kind === 'gallery_ref'
        ? 'gallery_ref'
        : first?.kind === 'photo'
          ? 'photo'
          : first?.kind === 'video'
            ? 'video'
            : first?.kind === 'audio'
              ? 'voice'
              : 'document';

    await addDoc(collection(db, roomPath, 'messages'), {
      senderId: firebaseUser.uid,
      senderName: profile.displayName,
      senderPhoto: profile.photoURL || '',
      text: caption || (attachments.length === 1 ? first.name : `${attachments.length} files shared`),
      mediaUrl: first?.url || '',
      mediaName: first?.name || '',
      mediaSize: first?.sizeBytes || 0,
      mediaType: mappedType,
      galleryMediaId: first?.galleryMediaId || '',
      attachments: attachments.slice(0, 10),
      replyToId: replyTo?.id || '',
      replyToText: replyTo?.text?.slice(0, 160) || '',
      deleted: false,
      reactions: {},
      deliveredTo,
      readBy,
      createdAt: now,
    });

    await updateDoc(doc(db, roomPath), {
      lastMessageText: caption || `Shared ${attachments.length} file(s)`,
      lastMessageAt: now,
      lastSenderId: firebaseUser.uid,
      lastSenderName: profile.displayName,
      unreadCounts,
    });
    setReplyTo(null);
    notify(`Sent ${attachments.length} attachment(s)`);
  };

  const toggleVoiceRecording = async () => {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      audioChunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const file = new File([blob], `voice_${Date.now()}.webm`, { type: 'audio/webm' });
        try {
          const uploaded = await uploadFileWithProgress(file, {
            isPublic: false,
            maxSizeMb: settings.maxUploadSizeMb,
            driveContext: mode === 'group' ? 'group_chat' : 'personal_chat',
            conversationId: mode === 'dm' ? selectedRoomId || undefined : undefined,
            groupId: mode === 'group' ? selectedRoomId || undefined : undefined,
          }).promise;
          await handleSendAttachments(
            [
              {
                id: uploaded.fileId,
                fileId: uploaded.fileId,
                name: 'Voice message',
                url: uploaded.url,
                mimeType: uploaded.mimeType,
                sizeBytes: uploaded.sizeBytes,
                kind: 'audio',
              },
            ],
            'Voice message',
          );
        } catch {
          notify('Could not upload voice message.');
        }
      };
      mediaRecorderRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      notify('Microphone permission is required for voice notes.');
    }
  };

  const handleToggleReaction = async (msg: ChatMessage, emoji: string) => {
    if (!selectedRoomId || !firebaseUser) return;
    const roomPath = mode === 'dm' ? `conversations/${selectedRoomId}` : `groups/${selectedRoomId}`;
    const reactions = { ...(msg.reactions || {}) };
    const list = new Set(reactions[emoji] || []);
    if (list.has(firebaseUser.uid)) list.delete(firebaseUser.uid);
    else list.add(firebaseUser.uid);
    if (list.size === 0) delete reactions[emoji];
    else reactions[emoji] = Array.from(list).slice(0, 50);
    await updateDoc(doc(db, roomPath, 'messages', msg.id), {
      reactions,
      updatedAt: new Date().toISOString(),
    });
  };

  const handlePinMessage = async (msg: ChatMessage) => {
    if (!selectedRoomId) return;
    const roomPath = mode === 'dm' ? `conversations/${selectedRoomId}` : `groups/${selectedRoomId}`;
    await updateDoc(doc(db, roomPath, 'messages', msg.id), {
      pinned: !msg.pinned,
      updatedAt: new Date().toISOString(),
    });
    if (mode === 'group') {
      await updateDoc(doc(db, roomPath), { pinnedMessage: msg.pinned ? '' : msg.text.slice(0, 200) });
    }
    notify(msg.pinned ? 'Unpinned message' : 'Pinned message');
  };

  const handleDeleteMessage = async (msg: ChatMessage) => {
    if (!selectedRoomId) return;
    const roomPath = mode === 'dm' ? `conversations/${selectedRoomId}` : `groups/${selectedRoomId}`;
    await updateDoc(doc(db, roomPath, 'messages', msg.id), {
      deleted: true,
      text: 'This message was deleted',
      attachments: [],
      mediaUrl: '',
      updatedAt: new Date().toISOString(),
    });
    notify('Message deleted');
  };

  const handleForwardMessage = async (targetType: 'dm' | 'group', targetId: string) => {
    if (!forwardingMsg || !firebaseUser || !profile) return;
    const path = targetType === 'dm' ? `conversations/${targetId}` : `groups/${targetId}`;
    const now = new Date().toISOString();
    const { deliveredTo, readBy, unreadCounts } = buildDeliveryAndUnread(targetType, targetId);
    await addDoc(collection(db, path, 'messages'), {
      senderId: firebaseUser.uid,
      senderName: profile.displayName,
      senderPhoto: profile.photoURL || '',
      text: forwardingMsg.text,
      mediaType: forwardingMsg.mediaType,
      mediaUrl: forwardingMsg.mediaUrl || '',
      mediaName: forwardingMsg.mediaName || '',
      attachments: forwardingMsg.attachments || [],
      forwarded: true,
      deleted: false,
      reactions: {},
      deliveredTo,
      readBy,
      createdAt: now,
    });
    await updateDoc(doc(db, path), {
      lastMessageText: forwardingMsg.text.slice(0, 120),
      lastMessageAt: now,
      lastSenderId: firebaseUser.uid,
      lastSenderName: profile.displayName,
      unreadCounts,
    });
    setForwardingMsg(null);
    notify('Message forwarded');
  };

  const handleCreatePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRoomId || !firebaseUser || !profile || !pollQuestion.trim()) return;
    const opts = pollOptionsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 8)
      .map((text, idx) => ({ id: `opt-${idx + 1}`, text }));
    if (opts.length < 2) {
      notify('Add at least 2 poll options.');
      return;
    }
    await addDoc(collection(db, 'groups', selectedRoomId, 'polls'), {
      question: pollQuestion.trim().slice(0, 240),
      options: opts,
      votes: {},
      createdBy: firebaseUser.uid,
      creatorName: profile.displayName,
      closed: false,
      createdAt: new Date().toISOString(),
    });
    setPollQuestion('');
    setShowNewPollModal(false);
    notify('Poll posted to group');
  };

  const handleVotePoll = async (poll: Poll, optionId: string) => {
    if (!selectedRoomId || !firebaseUser || poll.closed) return;
    await updateDoc(doc(db, 'groups', selectedRoomId, 'polls', poll.id), {
      votes: { ...(poll.votes || {}), [firebaseUser.uid]: optionId },
    });
  };

  const filteredMessages = useMemo(() => {
    const q = msgSearch.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter((m) => m.text.toLowerCase().includes(q) || (m.mediaName || '').toLowerCase().includes(q));
  }, [messages, msgSearch]);

  const groupMediaAttachments = useMemo(() => {
    const out: MessageAttachment[] = [];
    messages.forEach((m) => {
      (m.attachments || []).forEach((a) => out.push(a));
    });
    return out;
  }, [messages]);

  const typingNames = Object.values(typingUsers);

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl lg:rounded-2xl overflow-hidden flex flex-col lg:flex-row h-[calc(100vh-116px)] lg:h-[calc(100vh-100px)] min-h-[460px]">
      {toast && (
        <div className="fixed bottom-16 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-medium shadow-lg whitespace-nowrap">
          {toast}
        </div>
      )}

      {/* Conversations / Groups List (toggle on mobile, fixed sidebar on desktop) */}
      <aside className={`${showMobileList ? 'flex' : 'hidden'} lg:flex w-full lg:w-80 xl:w-96 lg:flex-none lg:border-r lg:border-slate-200 lg:dark:border-slate-800 flex-1 flex-col min-h-0`}>
        <div className="px-3 py-2.5 border-b border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display font-bold text-sm leading-tight">
              {mode === 'dm' ? 'Personal Chats' : 'Afnan Friends Groups'}
            </h2>
            <button
              type="button"
              onClick={() => (mode === 'dm' ? setShowNewDmPicker(true) : setShowNewGroupModal(true))}
              className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60"
              title={mode === 'dm' ? 'New personal chat' : 'Create group'}
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={roomSearch}
              onChange={(e) => setRoomSearch(e.target.value)}
              placeholder={mode === 'dm' ? 'Search chats...' : 'Search groups...'}
              className="w-full pl-8 pr-2.5 py-1.5 text-[11px] rounded-lg bg-slate-100 dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
          {mode === 'dm' ? (
            conversations.length === 0 ? (
              <div className="p-6 text-center space-y-3">
                <MessageCircle className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" />
                <p className="text-xs text-slate-500">No personal conversations yet.</p>
                <button
                  type="button"
                  onClick={() => setShowNewDmPicker(true)}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
                >
                  Start a Chat
                </button>
              </div>
            ) : (
              conversations
                .filter((c) => {
                  const other = getOtherMember(c);
                  return !roomSearch.trim() || (other?.displayName || '').toLowerCase().includes(roomSearch.toLowerCase());
                })
                .map((c) => {
                  const other = getOtherMember(c);
                  const active = c.id === selectedRoomId;
                  const online = Boolean(other && onlineUids.has(other.uid));
                  const unreadCount = firebaseUser ? c.unreadCounts?.[firebaseUser.uid] || 0 : 0;
                  const lastIsMine = Boolean(firebaseUser && c.lastSenderId === firebaseUser.uid);
                  const otherUnread = other ? c.unreadCounts?.[other.uid] || 0 : 0;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setSelectedRoomId(c.id);
                        setShowMobileList(false);
                      }}
                      className={`w-full px-3 py-2 flex items-center gap-2.5 text-left transition-colors ${
                        active ? 'bg-emerald-50/70 dark:bg-emerald-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <UserAvatar src={other?.photoURL} name={other?.displayName || 'Member'} size="sm" online={online} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold truncate">{other?.displayName || 'Member'}</p>
                          <span className={`text-[9px] shrink-0 tabular-nums ${unreadCount > 0 ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-slate-400'}`}>
                            {formatRelativeTime(c.lastMessageAt)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <p className={`text-[10px] truncate flex items-center gap-1 min-w-0 ${unreadCount > 0 ? 'text-slate-900 dark:text-white font-medium' : 'text-slate-500 dark:text-slate-400'}`}>
                            {lastIsMine && c.lastMessageText && (
                              otherUnread === 0
                                ? <CheckCheck className="w-3 h-3 text-sky-500 shrink-0" />
                                : online
                                  ? <CheckCheck className="w-3 h-3 text-slate-400 shrink-0" />
                                  : <Check className="w-3 h-3 text-slate-400 shrink-0" />
                            )}
                            <span className="truncate">
                              {c.lastMessageText
                                ? lastIsMine
                                  ? `You: ${formatStickerPreview(c.lastMessageText)}`
                                  : formatStickerPreview(c.lastMessageText)
                                : 'Say hi!'}
                            </span>
                          </p>
                          {unreadCount > 0 && (
                            <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-500 text-white text-[9px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                              {unreadCount > 99 ? '99+' : unreadCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
            )
          ) : groups.length === 0 ? (
            <div className="p-6 text-center space-y-3">
              <Users className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" />
              <p className="text-xs text-slate-500">No groups created yet.</p>
              <button
                type="button"
                onClick={() => setShowNewGroupModal(true)}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
              >
                Create Group
              </button>
            </div>
          ) : (
            groups
              .filter((g) => !roomSearch.trim() || g.name.toLowerCase().includes(roomSearch.toLowerCase()))
              .map((g) => {
                const active = g.id === selectedRoomId;
                const unreadCount = firebaseUser ? g.unreadCounts?.[firebaseUser.uid] || 0 : 0;
                const lastIsMine = Boolean(firebaseUser && g.lastSenderId === firebaseUser.uid);
                const senderLabel = g.lastSenderName
                  ? lastIsMine
                    ? 'You'
                    : g.lastSenderName.split(' ')[0]
                  : '';
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => {
                      setSelectedRoomId(g.id);
                      setShowMobileList(false);
                    }}
                    className={`w-full px-3 py-2 flex items-center gap-2.5 text-left transition-colors ${
                      active ? 'bg-emerald-50/70 dark:bg-emerald-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <UserAvatar src={g.photoURL} name={g.name} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold truncate">{g.name}</p>
                        <span className={`text-[9px] shrink-0 tabular-nums ${unreadCount > 0 ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-slate-400'}`}>
                          {formatRelativeTime(g.lastMessageAt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p className={`text-[10px] truncate min-w-0 ${unreadCount > 0 ? 'text-slate-900 dark:text-white font-medium' : 'text-slate-500 dark:text-slate-400'}`}>
                          {g.lastMessageText
                            ? senderLabel
                              ? `${senderLabel}: ${formatStickerPreview(g.lastMessageText)}`
                              : formatStickerPreview(g.lastMessageText)
                            : `${g.memberCount} members`}
                        </p>
                        {unreadCount > 0 && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-500 text-white text-[9px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                            {unreadCount > 99 ? '99+' : unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
          )}
        </div>
      </aside>

      {/* Main Conversation Pane (full-width on mobile, beside list on desktop) */}
      <section className={`${showMobileList ? 'hidden' : 'flex'} lg:flex w-full flex-1 flex-col min-w-0 min-h-0`}>
        {!selectedRoomId ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-slate-500">
            <MessageCircle className="w-10 h-10 text-slate-300 dark:text-slate-700 mb-2" />
            <h3 className="font-display font-semibold text-sm text-slate-800 dark:text-slate-200">
              Select a {mode === 'dm' ? 'chat' : 'group'} to open
            </h3>
          </div>
        ) : (
          <>
            {/* Room Top Bar */}
            <header className="px-2.5 lg:px-4 py-1.5 lg:py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-1.5 shrink-0">
              <div className="flex items-center gap-1.5 lg:gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    setShowMobileList(true);
                    setSelectedRoomId(null);
                  }}
                  className="lg:hidden p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 shrink-0"
                  aria-label="Back to list"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                {mode === 'dm' && activeConv ? (
                  <>
                    <UserAvatar
                      src={getOtherMember(activeConv)?.photoURL}
                      name={getOtherMember(activeConv)?.displayName || 'Member'}
                      size="xs"
                      online={Boolean(getOtherMember(activeConv) && onlineUids.has(getOtherMember(activeConv)!.uid))}
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate leading-tight">{getOtherMember(activeConv)?.displayName || 'Member'}</p>
                      <p className="text-[9px] text-emerald-600 dark:text-emerald-400 leading-tight">
                        {typingNames.length > 0
                          ? 'Typing...'
                          : getOtherMember(activeConv) && onlineUids.has(getOtherMember(activeConv)!.uid)
                            ? 'Online'
                            : 'Offline'}
                      </p>
                    </div>
                  </>
                ) : activeGroup ? (
                  <>
                    <UserAvatar src={activeGroup.photoURL} name={activeGroup.name} size="xs" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate leading-tight">{activeGroup.name}</p>
                      <p className="text-[9px] text-slate-500 dark:text-slate-400 tabular-nums leading-tight">
                        {typingNames.length > 0
                          ? `${typingNames.join(', ')} typing...`
                          : `${activeGroup.memberCount} members`}
                      </p>
                    </div>
                  </>
                ) : null}
              </div>

              <div className="flex items-center gap-0.5 shrink-0">
                {mode === 'group' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowNewPollModal(true)}
                      className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                      title="Create Poll"
                    >
                      <BarChart3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowGroupMedia((s) => !s)}
                      className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                      title="Group Media & Files"
                    >
                      <Images className="w-4 h-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setShowMsgSearch((s) => !s)}
                  className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                  title="Search messages"
                >
                  <Search className="w-4 h-4" />
                </button>
                {mode === 'dm' && activeConv && (
                  <button
                    type="button"
                    onClick={async () => {
                      const archived = new Set(activeConv.archivedBy || []);
                      if (archived.has(firebaseUser!.uid)) archived.delete(firebaseUser!.uid);
                      else archived.add(firebaseUser!.uid);
                      await updateDoc(doc(db, 'conversations', activeConv.id), { archivedBy: Array.from(archived) });
                      notify('Archive updated');
                    }}
                    className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                    title="Archive chat"
                  >
                    <Archive className="w-4 h-4" />
                  </button>
                )}
              </div>
            </header>

            {showMsgSearch && (
              <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
                <input
                  type="text"
                  value={msgSearch}
                  onChange={(e) => setMsgSearch(e.target.value)}
                  placeholder="Search messages or filenames..."
                  className="w-full px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            )}

            {/* Pinned message banner */}
            {mode === 'group' && activeGroup?.pinnedMessage && (
              <div className="px-2.5 py-1.5 bg-blue-50/80 dark:bg-blue-950/40 border-b border-blue-200/60 dark:border-blue-900/50 flex items-center gap-1.5 text-[10px] text-blue-900 dark:text-blue-200 shrink-0">
                <Pin className="w-3 h-3 text-blue-600 shrink-0" />
                <span className="truncate flex-1">
                  <strong>Pinned:</strong> {activeGroup.pinnedMessage}
                </span>
              </div>
            )}

            {/* Scrollable Messages & Group Polls */}
            <div className="flex-1 overflow-y-auto p-2.5 space-y-2 bg-slate-50/60 dark:bg-slate-950/40">
              {/* Group Polls */}
              {mode === 'group' && polls.map((poll) => {
                const totalVotes = Object.keys(poll.votes || {}).length;
                const myChoice = firebaseUser ? poll.votes?.[firebaseUser.uid] : undefined;
                return (
                  <div
                    key={poll.id}
                    className="max-w-md mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 flex items-center gap-1">
                          <BarChart3 className="w-3 h-3" /> Group Poll
                        </p>
                        <p className="font-semibold text-sm text-slate-900 dark:text-slate-100 mt-0.5">{poll.question}</p>
                      </div>
                      <span className="text-[11px] text-slate-400 tabular-nums shrink-0">{totalVotes} votes</span>
                    </div>
                    <div className="space-y-2">
                      {poll.options.map((opt) => {
                        const count = Object.values(poll.votes || {}).filter((v) => v === opt.id).length;
                        const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                        const active = myChoice === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => handleVotePoll(poll, opt.id)}
                            className={`w-full relative overflow-hidden rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors ${
                              active
                                ? 'border-emerald-500 text-emerald-900 dark:text-emerald-200'
                                : 'border-slate-200 dark:border-slate-700 hover:border-blue-400'
                            }`}
                          >
                            <div
                              className={`absolute inset-y-0 left-0 transition-all ${active ? 'bg-emerald-500/15' : 'bg-blue-500/10'}`}
                              style={{ width: `${pct}%` }}
                            />
                            <div className="relative flex items-center justify-between gap-2">
                              <span className="flex items-center gap-1.5">
                                {active && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                                {opt.text}
                              </span>
                              <span className="font-mono tabular-nums text-[11px] text-slate-500">{pct}%</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {filteredMessages.map((msg) => {
                const mine = msg.senderId === firebaseUser?.uid;
                const attachments = msg.attachments && msg.attachments.length > 0
                  ? msg.attachments
                  : msg.mediaUrl
                    ? [
                        {
                          id: msg.id,
                          name: msg.mediaName || 'Attachment',
                          url: msg.mediaUrl,
                          mimeType: msg.mediaType === 'photo' || msg.mediaType === 'gallery_ref' ? 'image/jpeg' : msg.mediaType === 'video' ? 'video/mp4' : msg.mediaType === 'voice' ? 'audio/webm' : 'application/octet-stream',
                          sizeBytes: msg.mediaSize || 0,
                          kind: msg.mediaType === 'voice' ? 'audio' : msg.mediaType === 'gallery_ref' ? 'gallery_ref' : msg.mediaType === 'photo' ? 'photo' : msg.mediaType === 'video' ? 'video' : 'document',
                        } as MessageAttachment,
                      ]
                    : [];

                return (
                  <div key={msg.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'} group`}>
                    <div className={`max-w-[88%] lg:max-w-[68%] rounded-xl px-2.5 lg:px-3 py-1.5 lg:py-2 shadow-sm border ${
                      mine
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200/80 dark:border-emerald-800/70 text-slate-900 dark:text-slate-100 rounded-br-sm'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-bl-sm'
                    }`}>
                      {!mine && mode === 'group' && (
                        <p className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 mb-0.5">{msg.senderName}</p>
                      )}
                      {msg.forwarded && (
                        <p className="text-[10px] italic text-slate-400 mb-0.5">Forwarded</p>
                      )}
                      {msg.replyToText && (
                        <div className="mb-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900/5 dark:bg-white/5 text-[11px] text-slate-600 dark:text-slate-300 truncate border-l-2 border-emerald-500">
                          {msg.replyToText}
                        </div>
                      )}

                      {/* Universal Attachments Rendering */}
                      {!msg.deleted && attachments.length > 0 && (
                        <div className="space-y-2 mb-1.5">
                          {attachments.map((att) => {
                            if ((att.kind === 'photo' || att.kind === 'gallery_ref') && isSafeMediaUrl(att.url)) {
                              return (
                                <div key={att.id} className="rounded-xl overflow-hidden border border-slate-200/60 dark:border-slate-700/60">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setZoomViewer({
                                        items: [{ id: att.id, url: att.url, title: att.name, filename: att.name }],
                                        index: 0,
                                      })
                                    }
                                    className="block w-full cursor-zoom-in focus:outline-none"
                                    title="Click to zoom HD"
                                  >
                                    <SafeMediaImage src={att.url} alt={att.name} className="max-h-64 w-full object-cover hover:opacity-95 transition-opacity" />
                                  </button>
                                  <div className="px-2.5 py-1.5 bg-white/80 dark:bg-slate-900/80 flex items-center justify-between gap-2 text-[11px]">
                                    <span className="truncate font-medium">{att.name}</span>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setZoomViewer({
                                            items: [{ id: att.id, url: att.url, title: att.name, filename: att.name }],
                                            index: 0,
                                          })
                                        }
                                        className="text-blue-600 dark:text-blue-400 hover:underline"
                                      >
                                        Zoom
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => triggerSingleDownload(att.url, att.name, 'original')}
                                        className="text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-0.5"
                                      >
                                        <Download className="w-3 h-3" /> Save
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              );
                            }
                            if (att.kind === 'video' && isSafeMediaUrl(att.url)) {
                              return (
                                <div key={att.id} className="rounded-xl overflow-hidden border border-slate-200/60 dark:border-slate-700/60">
                                  <video src={att.url} controls className="max-h-60 w-full bg-black" />
                                  <div className="px-2.5 py-1.5 flex items-center justify-between text-[11px]">
                                    <span className="truncate">{att.name}</span>
                                    <button type="button" onClick={() => triggerSingleDownload(att.url, att.name)} className="text-emerald-600 font-medium">Download</button>
                                  </div>
                                </div>
                              );
                            }
                            if (att.kind === 'audio' && isSafeMediaUrl(att.url)) {
                              return (
                                <div key={att.id} className="p-2 rounded-xl bg-slate-100/80 dark:bg-slate-800/80 space-y-1">
                                  <audio src={att.url} controls className="h-8 max-w-full" />
                                  <div className="flex items-center justify-between text-[10px] text-slate-500">
                                    <span className="truncate">{att.name}</span>
                                    <button type="button" onClick={() => triggerSingleDownload(att.url, att.name)} className="text-emerald-600">Download</button>
                                  </div>
                                </div>
                              );
                            }
                            // Documents, PDFs, Spreadsheets, Presentations, Archives
                            return (
                              <div
                                key={att.id}
                                className="p-2.5 rounded-xl bg-slate-100/90 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 flex items-center gap-2.5 min-w-[210px]"
                              >
                                <div className="w-9 h-9 rounded-lg bg-white dark:bg-slate-900 flex items-center justify-center shrink-0">
                                  <FileKindIcon kind={att.kind} className="w-5 h-5" />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-semibold truncate">{att.name}</p>
                                  <p className="text-[10px] text-slate-500 tabular-nums">{formatBytes(att.sizeBytes)}</p>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  {isSafeMediaUrl(att.url) && (
                                    <a
                                      href={att.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700"
                                      title="Open"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                    </a>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => triggerSingleDownload(att.url, att.name)}
                                    className="p-1.5 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-400"
                                    title="Download file"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {(() => {
                        const sticker = !msg.deleted ? parseStickerMessage(msg.text) : null;
                        if (sticker) {
                          return <StickerBubble sticker={sticker} />;
                        }
                        return (
                          <p className={`text-xs leading-snug whitespace-pre-wrap break-words ${msg.deleted ? 'italic text-slate-400' : ''}`}>
                            {msg.text}
                          </p>
                        );
                      })()}

                      <div className="mt-0.5 flex items-center justify-end gap-1 text-[9px] text-slate-400 tabular-nums">
                        {msg.edited && <span>edited</span>}
                        <span>{formatClockTime(msg.createdAt)}</span>
                        {mine && !msg.deleted && renderMessageTick(msg, mode, activeConv)}
                      </div>
                    </div>

                    {/* Reactions */}
                    {msg.reactions && Object.keys(msg.reactions).length > 0 && (
                      <div className="flex items-center gap-1 mt-1 px-1">
                        {Object.entries(msg.reactions).map(([em, uids]) => (
                          <button
                            key={em}
                            type="button"
                            onClick={() => handleToggleReaction(msg, em)}
                            className="px-1.5 py-0.5 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] tabular-nums shadow-sm"
                          >
                            {em} {uids.length}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Message Hover Action Strip */}
                    {!msg.deleted && (
                      <div className="mt-0.5 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                        {['👍', '❤️', '😂'].map((em) => (
                          <button key={em} type="button" onClick={() => handleToggleReaction(msg, em)} className="px-1 py-0.5 text-xs hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded">
                            {em}
                          </button>
                        ))}
                        <button type="button" onClick={() => setReplyTo(msg)} className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200" title="Reply">
                          <Reply className="w-3 h-3" />
                        </button>
                        <button type="button" onClick={() => { navigator.clipboard?.writeText(msg.text); notify('Copied'); }} className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200" title="Copy">
                          <Copy className="w-3 h-3" />
                        </button>
                        <button type="button" onClick={() => setForwardingMsg(msg)} className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200" title="Forward">
                          <Forward className="w-3 h-3" />
                        </button>
                        <button type="button" onClick={() => handlePinMessage(msg)} className="p-1 text-slate-400 hover:text-blue-600" title="Pin">
                          <Pin className="w-3 h-3" />
                        </button>
                        {mine && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMsg(msg);
                              setMsgText(msg.text);
                            }}
                            className="p-1 text-slate-400 hover:text-slate-700"
                            title="Edit"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                        )}
                        {(mine || isAdmin) && (
                          <button type="button" onClick={() => handleDeleteMessage(msg)} className="p-1 text-slate-400 hover:text-red-600" title="Delete">
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>

            {/* Reply / Edit Bar */}
            {(replyTo || editingMsg) && (
              <div className="px-4 py-2 bg-slate-100 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-xs">
                <span className="truncate">
                  {editingMsg ? (
                    <><strong>Editing:</strong> {editingMsg.text}</>
                  ) : (
                    <><strong>Replying to {replyTo?.senderName}:</strong> {replyTo?.text}</>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setReplyTo(null);
                    setEditingMsg(null);
                    if (editingMsg) setMsgText('');
                  }}
                  className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Full Tabbed Emoji & Sticker Picker */}
            {showEmojiPicker && (
              <EmojiStickerPicker
                onPickEmoji={(em) => setMsgText((prev) => prev + em)}
                onSendSticker={handleSendSticker}
              />
            )}

            {/* Compact Message Input Bar */}
            <form onSubmit={handleSendText} className="px-2 py-1.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowEmojiPicker((s) => !s)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 shrink-0"
                aria-label="Emoji"
              >
                <Smile className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setUploadModalOpen(true)}
                className="p-1.5 rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 shrink-0"
                title="Attach from App Gallery, Phone, or Computer"
                aria-label="Attach files"
              >
                <Paperclip className="w-4 h-4" />
              </button>

              <input
                type="text"
                value={msgText}
                onChange={(e) => {
                  setMsgText(e.target.value);
                  emitTyping(true);
                  if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
                  typingTimeoutRef.current = setTimeout(() => emitTyping(false), 1800);
                }}
                placeholder="Message..."
                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />

              {msgText.trim() ? (
                <button
                  type="submit"
                  disabled={sending}
                  className="p-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shrink-0"
                  aria-label="Send message"
                >
                  {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={toggleVoiceRecording}
                  className={`p-2 rounded-lg shrink-0 text-white transition-colors ${
                    recording ? 'bg-red-600 animate-pulse' : 'bg-emerald-600 hover:bg-emerald-700'
                  }`}
                  aria-label={recording ? 'Stop recording' : 'Record voice note'}
                  title={recording ? 'Stop & send voice note' : 'Record voice note'}
                >
                  {recording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
              )}
            </form>
          </>
        )}
      </section>

      {/* Group Shared Media Drawer (sheet on mobile, centered dialog on desktop) */}
      {showGroupMedia && mode === 'group' && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setShowGroupMedia(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[480px] sm:max-w-lg max-h-[65vh] sm:max-h-[75vh] bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-2xl sm:rounded-2xl p-3.5 sm:p-5 space-y-2.5 overflow-y-auto shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-xs">Shared Media &amp; Files ({groupMediaAttachments.length})</h3>
              <button type="button" onClick={() => setShowGroupMedia(false)} className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            {groupMediaAttachments.length === 0 ? (
              <p className="text-[11px] text-slate-500 py-4 text-center">No files shared in this group yet.</p>
            ) : (
              <div className="space-y-1.5">
                {groupMediaAttachments.map((att, idx) => {
                  const isPhoto = (att.kind === 'photo' || att.kind === 'gallery_ref') && isSafeMediaUrl(att.url);
                  return (
                    <div key={`${att.id}-${idx}`} className="flex items-center gap-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60">
                      <FileKindIcon kind={att.kind} className="w-4 h-4 shrink-0" />
                      {isPhoto ? (
                        <button
                          type="button"
                          onClick={() => {
                            const photoItems = groupMediaAttachments
                              .filter((a) => (a.kind === 'photo' || a.kind === 'gallery_ref') && isSafeMediaUrl(a.url))
                              .map((a) => ({ id: a.id, url: a.url, title: a.name, filename: a.name }));
                            const pIdx = Math.max(0, photoItems.findIndex((p) => p.id === att.id));
                            setZoomViewer({ items: photoItems, index: pIdx });
                          }}
                          className="text-[11px] truncate flex-1 text-left hover:text-emerald-600 cursor-zoom-in"
                        >
                          {att.name}
                        </button>
                      ) : (
                        <span className="text-[11px] truncate flex-1">{att.name}</span>
                      )}
                      <button type="button" onClick={() => triggerSingleDownload(att.url, att.name, 'original')} className="text-emerald-600 p-1">
                        <Download className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Full-Resolution Photo Zoom Viewer */}
      <PhotoZoomModal
        open={Boolean(zoomViewer)}
        items={zoomViewer?.items || []}
        initialIndex={zoomViewer?.index ?? 0}
        onClose={() => setZoomViewer(null)}
      />

      {/* Smart "Choose Upload Source" Modal */}
      <UploadSourceModal
        open={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        maxUploadSizeMb={settings.maxUploadSizeMb}
        driveContext={mode === 'group' ? 'group_chat' : 'personal_chat'}
        conversationId={mode === 'dm' ? selectedRoomId || undefined : undefined}
        groupId={mode === 'group' ? selectedRoomId || undefined : undefined}
        onSendAttachments={handleSendAttachments}
      />

      {/* New DM Member Picker */}
      {showNewDmPicker && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowNewDmPicker(false)}>
          <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Start Personal Chat</h3>
              <button type="button" onClick={() => setShowNewDmPicker(false)}><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-1.5 max-h-72 overflow-y-auto">
              {members.filter((m) => m.uid !== firebaseUser?.uid).map((m) => (
                <button
                  key={m.uid}
                  type="button"
                  onClick={() => handleStartDm(m)}
                  className="w-full p-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-3 text-left"
                >
                  <UserAvatar src={m.photoURL} name={m.displayName} size="sm" online={onlineUids.has(m.uid)} />
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{m.displayName}</p>
                    <p className="text-xs text-slate-500 truncate">@{m.username}</p>
                  </div>
                </button>
              ))}
              {members.filter((m) => m.uid !== firebaseUser?.uid).length === 0 && (
                <p className="text-xs text-slate-500 py-4 text-center">No other members registered yet. Invite friends to sign in!</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create Group Modal */}
      {showNewGroupModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowNewGroupModal(false)}>
          <form onSubmit={handleCreateGroup} onClick={(e) => e.stopPropagation()} className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <h3 className="font-display font-bold text-base">Create Group Chat</h3>
            <input type="text" value={newGroupName} onChange={(e) => setNewGroupName(e.target.value)} placeholder="Group name (e.g. Trek Squad)" className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm" required />
            <input type="text" value={newGroupDesc} onChange={(e) => setNewGroupDesc(e.target.value)} placeholder="Description (optional)" className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm" />
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setShowNewGroupModal(false)} className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold">Create</button>
            </div>
          </form>
        </div>
      )}

      {/* Create Poll Modal */}
      {showNewPollModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowNewPollModal(false)}>
          <form onSubmit={handleCreatePoll} onClick={(e) => e.stopPropagation()} className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <h3 className="font-display font-bold text-base">Create Group Poll</h3>
            <input type="text" value={pollQuestion} onChange={(e) => setPollQuestion(e.target.value)} placeholder="Ask the group..." className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm" required />
            <textarea rows={4} value={pollOptionsText} onChange={(e) => setPollOptionsText(e.target.value)} placeholder="One option per line" className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm" required />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowNewPollModal(false)} className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold">Post Poll</button>
            </div>
          </form>
        </div>
      )}

      {/* Forward Message Modal */}
      {forwardingMsg && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setForwardingMsg(null)}>
          <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display font-bold text-base">Forward Message</h3>
            <div className="space-y-1.5 max-h-60 overflow-y-auto">
              {groups.map((g) => (
                <button key={g.id} type="button" onClick={() => handleForwardMessage('group', g.id)} className="w-full px-3 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between text-xs font-medium">
                  <span>{g.name}</span>
                  <Forward className="w-3.5 h-3.5 text-emerald-600" />
                </button>
              ))}
              {conversations.map((c) => (
                <button key={c.id} type="button" onClick={() => handleForwardMessage('dm', c.id)} className="w-full px-3 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between text-xs font-medium">
                  <span>{getOtherMember(c)?.displayName || 'Personal Chat'}</span>
                  <Forward className="w-3.5 h-3.5 text-emerald-600" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
