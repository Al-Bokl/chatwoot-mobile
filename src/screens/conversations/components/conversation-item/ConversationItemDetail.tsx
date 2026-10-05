/* eslint-disable react/display-name */
import React, { memo, useState } from 'react';
import { Dimensions, ImageURISource, Text } from 'react-native';

import { Avatar } from '@/components-next/common';
import { NativeView } from '@/components-next/native-components';
import { tailwind } from '@/theme';
import { Agent, Conversation, ConversationAdditionalAttributes, Message } from '@/types';

import { ConversationId } from './ConversationId';
import { ConversationLastMessage } from './ConversationLastMessage';
import { PriorityIndicator, ChannelIndicator } from '@/components-next/list-components';
import { UnreadIndicator } from './UnreadIndicator';
import { SLAIndicator } from './SLAIndicator';
import { LastActivityTime } from './LastActivityTime';
import { SLA } from '@/types/common/SLA';
import { Inbox } from '@/types/Inbox';
import { TypingMessage } from './TypingMessage';

const { width } = Dimensions.get('screen');

type ConversationDetailSubCellProps = Pick<
  Conversation,
  'id' | 'priority' | 'unreadCount' | 'inboxId' | 'slaPolicyId'
> & {
  senderName: string | null;
  assignee: Agent | null;
  timestamp: number;
  lastMessage?: Message | null;
  inbox: Inbox | null;
  appliedSla: SLA | null;
  appliedSlaConversationDetails?:
    | {
        firstReplyCreatedAt: number;
        waitingSince: number;
        status: string;
      }
    | Record<string, never>;
  additionalAttributes?: ConversationAdditionalAttributes;
  typingText?: string;
};

const checkIfPropsAreSame = (
  prev: ConversationDetailSubCellProps,
  next: ConversationDetailSubCellProps,
) => {
  // Scalars first — the common no-change case exits without touching arrays.
  if (
    prev.id !== next.id ||
    prev.priority !== next.priority ||
    prev.unreadCount !== next.unreadCount ||
    prev.inboxId !== next.inboxId ||
    prev.senderName !== next.senderName ||
    prev.assignee !== next.assignee ||
    prev.timestamp !== next.timestamp ||
    prev.lastMessage !== next.lastMessage ||
    prev.inbox !== next.inbox ||
    prev.slaPolicyId !== next.slaPolicyId ||
    prev.appliedSla !== next.appliedSla ||
    prev.additionalAttributes !== next.additionalAttributes ||
    prev.typingText !== next.typingText
  ) {
    return false;
  }
  // appliedSlaConversationDetails is rebuilt per render by the parent, so compare
  // its fields instead of the object identity (both-empty counts as equal).
  const prevSla = prev.appliedSlaConversationDetails as
    | { firstReplyCreatedAt?: number; waitingSince?: number; status?: string }
    | undefined;
  const nextSla = next.appliedSlaConversationDetails as
    | { firstReplyCreatedAt?: number; waitingSince?: number; status?: string }
    | undefined;
  return !(
    prevSla !== nextSla &&
    (prevSla?.firstReplyCreatedAt !== nextSla?.firstReplyCreatedAt ||
      prevSla?.waitingSince !== nextSla?.waitingSince ||
      prevSla?.status !== nextSla?.status)
  );
};

export const ConversationItemDetail = memo((props: ConversationDetailSubCellProps) => {
  const {
    id: conversationId,
    priority,
    unreadCount,
    assignee,
    senderName,
    timestamp,
    slaPolicyId,
    lastMessage,
    inbox,
    appliedSla,
    appliedSlaConversationDetails,
    additionalAttributes,
    typingText,
  } = props;

  const [shouldShowSLA, setShouldShowSLA] = useState(true);

  const hasPriority = priority !== null;

  // A conversation can carry a policy id without the applied SLA record being
  // serialised, so the record itself gates the indicator.
  const hasSLA = !!slaPolicyId && !!appliedSla && shouldShowSLA;

  if (!lastMessage) {
    return null;
  }

  return (
    <NativeView style={tailwind.style('flex-1 gap-1 py-3 border-b-[1px] border-b-blackA-A3')}>
      <NativeView style={tailwind.style('flex flex-row justify-between items-center h-[24px]')}>
        <NativeView style={tailwind.style('flex flex-row items-center h-[24px] gap-[5px]')}>
          <Text
            numberOfLines={1}
            style={tailwind.style(
              'text-base font-inter-medium-24 tracking-[0.24px] text-gray-950 capitalize',
              // Calculated based on the widths of other content,
              // We might have to do a 10-20px offset based on the max width of the timestamp
              `max-w-[${width - 250}px]`,
            )}>
            {senderName}
          </Text>
          <ConversationId id={conversationId} />
        </NativeView>
        <NativeView style={tailwind.style('flex flex-row items-center gap-2')}>
          {hasPriority ? <PriorityIndicator {...{ priority }} /> : null}
          {inbox && <ChannelIndicator inbox={inbox} additionalAttributes={additionalAttributes} />}
          <LastActivityTime timestamp={timestamp} />
        </NativeView>
      </NativeView>
      {hasSLA ? (
        <NativeView style={tailwind.style('flex flex-col items-center gap-1')}>
          <NativeView
            style={tailwind.style('flex flex-row w-full justify-between items-center gap-2')}>
            {typingText ? (
              <TypingMessage typingText={typingText} />
            ) : (
              <ConversationLastMessage numberOfLines={1} lastMessage={lastMessage as Message} />
            )}

            {unreadCount >= 1 && (
              <NativeView style={tailwind.style('flex-shrink-0')}>
                <UnreadIndicator count={unreadCount} />
              </NativeView>
            )}
          </NativeView>
          <NativeView
            style={tailwind.style('flex flex-row h-6 justify-between items-center gap-2')}>
            <NativeView style={tailwind.style('flex flex-row flex-1 gap-2 items-center')}>
              {hasSLA && appliedSla && (
                <SLAIndicator
                  slaPolicyId={slaPolicyId}
                  appliedSla={appliedSla}
                  appliedSlaConversationDetails={
                    appliedSlaConversationDetails as {
                      firstReplyCreatedAt: number;
                      waitingSince: number;
                      status: string;
                    }
                  }
                  onSLAStatusChange={setShouldShowSLA}
                />
              )}
            </NativeView>

            {assignee ? (
              <NativeView>
                <Avatar
                  size="sm"
                  name={assignee.name as string}
                  src={{ uri: assignee.thumbnail } as ImageURISource}
                  recyclingKey={assignee.thumbnail ?? `agent:${assignee.id}`}
                />
              </NativeView>
            ) : null}
          </NativeView>
        </NativeView>
      ) : (
        <NativeView style={tailwind.style('flex flex-row items-end gap-2')}>
          {typingText ? (
            <TypingMessage typingText={typingText} />
          ) : (
            <ConversationLastMessage numberOfLines={2} lastMessage={lastMessage as Message} />
          )}

          <NativeView style={tailwind.style('flex flex-row items-end gap-1')}>
            {assignee ? (
              <NativeView style={unreadCount >= 1 ? { paddingEnd: 4 } : undefined}>
                <Avatar
                  size="sm"
                  name={assignee.name as string}
                  src={{ uri: assignee.thumbnail } as ImageURISource}
                  recyclingKey={assignee.thumbnail ?? `agent:${assignee.id}`}
                />
              </NativeView>
            ) : null}

            {unreadCount >= 1 && <UnreadIndicator count={unreadCount} />}
          </NativeView>
        </NativeView>
      )}
    </NativeView>
  );
}, checkIfPropsAreSame);
