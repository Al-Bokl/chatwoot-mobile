import React from 'react';
import { Animated } from 'react-native';
import AutoHeightWebView from 'react-native-autoheight-webview';

import { isDarkModeEnabled, tailwind } from '@/theme';

import { EmailMeta } from './EmailMeta';
import { Message } from '@/types';
import { MarkdownBubble } from './MarkdownBubble';
import { MessageAttachments } from './MessageAttachments';
import { MESSAGE_TYPES } from '@/constants';

type EmailBubbleProps = {
  item: Message;
  variant: string;
  orientation?: string;
};

export const EmailBubble = (props: EmailBubbleProps) => {
  const messageItem = props.item as Message;
  const { sender, contentAttributes, messageType, content } = messageItem;

  const emailMessageContent = () => {
    const {
      htmlContent: { full: fullHTMLContent } = { full: undefined },
      textContent: { full: fullTextContent } = { full: undefined },
    } = contentAttributes?.email || {};

    if (fullHTMLContent) {
      return fullHTMLContent;
    }

    if (fullTextContent) {
      return fullTextContent.replace(/\n/g, '<br>');
    }

    return content || '';
  };

  const isOutgoing = messageType === MESSAGE_TYPES.OUTGOING;

  const FormattedEmail = emailMessageContent().replace('height:100%;', '');

  const baseStyle = `
        * {
          font-family: system,-apple-system,".SFNSText-Regular","San Francisco",Roboto,"Segoe UI","Helvetica Neue","Lucida Grande",sans-serif;
          font-size: 16px;
        }
        img{
          max-width: 100% !important;
        }
      `;
  // Outgoing emails render in a WebView with an explicit readable surface; in
  // dark mode the palette's background/high-contrast steps are interpolated so
  // the email is not a white rectangle on a dark screen. Incoming emails keep
  // their bubble surface (the bg-gray-100 token, which the dark instance flips
  // to the raised dark step) but need the same text flip — plain-text emails
  // would otherwise render stock black on the dark bubble. Light keeps its
  // exact previous CSS (outgoing: the explicit light surface; incoming: no
  // injection at all). Resolved per render — DirectionGate remounts on flips.
  const outgoingReadableStyle = `
        :root {
          color-scheme: dark;
        }
        html, body {
          background: ${tailwind.color('bg-white')};
          color: ${tailwind.color('text-black')};
        }
      `;
  const incomingReadableStyle = `
        :root {
          color-scheme: dark;
        }
        html, body {
          background: ${tailwind.color('bg-gray-100')};
          color: ${tailwind.color('text-black')};
        }
      `;
  const lightOutgoingStyle = `
        :root {
          color-scheme: light;
        }
        html, body {
          background: #ffffff;
          color: #111827;
        }
      `;
  const emailCustomStyle = isOutgoing
    ? `${isDarkModeEnabled() ? outgoingReadableStyle : lightOutgoingStyle}${baseStyle}`
    : `${isDarkModeEnabled() ? incomingReadableStyle : ''}${baseStyle}`;

  return (
    <React.Fragment>
      {contentAttributes && <EmailMeta {...{ contentAttributes, sender }} />}
      <Animated.View style={[tailwind.style('flex  w-full')]}>
        <Animated.View style={tailwind.style('w-full')}>
          {content && isOutgoing ? (
            <MarkdownBubble messageContent={content} variant={props.variant} />
          ) : (
            <AutoHeightWebView
              style={{ width: '100%', minHeight: 1, minWidth: '100%' }}
              scrollEnabled={false}
              forceDarkOn={false}
              customStyle={emailCustomStyle}
              source={{
                html: FormattedEmail,
              }}
              viewportContent={'width=device-width, user-scalable=no'}
            />
          )}
        </Animated.View>
        <MessageAttachments
          item={messageItem}
          variant={props.variant}
          orientation={props.orientation}
          mediaSize="thumbnail"
        />
      </Animated.View>
    </React.Fragment>
  );
};
