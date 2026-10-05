import React from 'react';
import { useAppDispatch, useAppSelector } from '@/hooks';
import {
  resetActionState,
  selectCurrentActionState,
} from '@/store/conversation/conversationActionSlice';

import { Sheet } from '@/components-next/common/sheet/Sheet';
import { useRefsContext } from '@/context';
import {
  UpdateAssignee,
  UpdateStatus,
} from '@/screens/conversations/components/conversation-actions';

const ActionBottomSheet = () => {
  const dispatch = useAppDispatch();
  const currentActionState = useAppSelector(selectCurrentActionState);

  const { actionsModalSheetRef } = useRefsContext();

  const actionHeight = currentActionState === 'Assign' ? 400 : 250;

  const handleOnDismiss = () => {
    dispatch(resetActionState());
  };

  return (
    <Sheet
      ref={actionsModalSheetRef}
      height={actionHeight}
      scrollable={currentActionState === 'Assign'}
      onDismiss={handleOnDismiss}>
      {currentActionState === 'Assign' ? <UpdateAssignee /> : null}
      {currentActionState === 'Status' ? <UpdateStatus /> : null}
    </Sheet>
  );
};

export default ActionBottomSheet;
