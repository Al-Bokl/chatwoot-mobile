import React, { useEffect, useState } from 'react';
import { Text } from 'react-native';

import { tailwind } from '@/theme';
import { NativeView } from '@/components-next/native-components';
import { formatShortRelativeTime } from '@/utils/dateTimeUtils';

// Constants from Vue component
const MINUTE_IN_MS = 60000;
const HOUR_IN_MS = MINUTE_IN_MS * 60;
const DAY_IN_MS = HOUR_IN_MS * 24;

type LastActivityTimeProps = {
  timestamp: number;
};

export const LastActivityTime = ({ timestamp }: LastActivityTimeProps) => {
  const [, setTick] = useState(0);

  useEffect(() => {
    const getRefreshTime = () => {
      const timeDiff = Date.now() - timestamp * 1000;
      if (timeDiff > DAY_IN_MS) return DAY_IN_MS;
      if (timeDiff > HOUR_IN_MS) return HOUR_IN_MS;
      return MINUTE_IN_MS;
    };

    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleTick = () => {
      timer = setTimeout(() => {
        setTick(prev => prev + 1);
        scheduleTick();
      }, getRefreshTime());
    };
    scheduleTick();

    return () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };
  }, [timestamp]);

  const lastActivityTime = formatShortRelativeTime(timestamp);

  return (
    <NativeView>
      <Text
        style={tailwind.style(
          'text-sm font-inter-420-20 leading-[16px] tracking-[0.32px] text-gray-700',
        )}>
        {lastActivityTime}
      </Text>
    </NativeView>
  );
};
