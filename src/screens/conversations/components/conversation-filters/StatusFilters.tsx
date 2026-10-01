import React, { useMemo } from 'react';
import { Pressable, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { useRefsContext } from '@/context';
import { selectFilters, setFilters } from '@/store/conversation/conversationFilterSlice';
import { selectIsSuperAdmin } from '@/store/auth/authSelectors';
import { TickIcon } from '@/svg-icons';
import { tailwind } from '@/theme';
import { StatusCollection } from '@/types';
import { getStatusFilterOptions, getStatusTypeIcon, useHaptic } from '@/utils';
import { BottomSheetHeader, Icon } from '@/components-next';
import { useAppDispatch, useAppSelector } from '@/hooks';
import i18n from '@/i18n';
import { StatusOptions } from '@/types';

type StatusCellProps = {
  value: StatusCollection;
  isLastItem: boolean;
};

const StatusCell = (props: StatusCellProps) => {
  const { filtersModalSheetRef } = useRefsContext();
  const { value, isLastItem } = props;
  const filters = useAppSelector(selectFilters);
  const dispatch = useAppDispatch();
  const hapticSelection = useHaptic();

  const handleStatusPress = () => {
    hapticSelection?.();
    dispatch(setFilters({ key: 'status', value: value.id }));
    setTimeout(() => filtersModalSheetRef.current?.dismiss(), 1);
  };

  return (
    <Pressable onPress={handleStatusPress} style={tailwind.style('flex flex-row items-center')}>
      <Animated.View>
        <Icon icon={value.icon} size={24} />
      </Animated.View>
      <Animated.View
        style={tailwind.style(
          'flex-1 ml-3 flex-row justify-between py-[11px] pr-3',
          !isLastItem ? 'border-b-[1px] border-blackA-A3' : '',
        )}>
        <Animated.Text
          style={tailwind.style(
            'text-base text-gray-950 font-inter-420-20 leading-[21px] tracking-[0.16px] capitalize',
          )}>
          {i18n.t(`CONVERSATION.FILTERS.STATUS.OPTIONS.${StatusOptions[value.id].toUpperCase()}`)}
        </Animated.Text>
        {filters.status === value.id ? <Icon icon={<TickIcon />} size={20} /> : null}
      </Animated.View>
    </Pressable>
  );
};

type StatusStackProps = {
  statusList: StatusCollection[];
};

const StatusStack = (props: StatusStackProps) => {
  const { statusList } = props;
  return (
    <Animated.View style={tailwind.style('py-1 pl-3')}>
      {statusList.map((value, index) => (
        <StatusCell key={index} {...{ value, isLastItem: index === statusList.length - 1 }} />
      ))}
    </Animated.View>
  );
};

export const StatusFilters = () => {
  const isSuperAdminUser = useAppSelector(selectIsSuperAdmin);

  const statusList = useMemo(
    () =>
      getStatusFilterOptions(isSuperAdminUser).map(id => ({
        id,
        icon: getStatusTypeIcon(id),
      })),
    [isSuperAdminUser],
  );

  return (
    <View>
      <BottomSheetHeader headerText={i18n.t('CONVERSATION.FILTERS.STATUS.TITLE')} />
      <StatusStack statusList={statusList} />
    </View>
  );
};
