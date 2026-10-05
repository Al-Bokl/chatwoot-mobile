import { AvailabilityStatus } from '@/types/common';
import reducer, {
  addContacts,
  addContact,
  clearAllContacts,
  updateContactsPresence,
  fetchContactById,
} from '../contactSlice';
import { contact } from './contactMockData';

jest.mock('@/services/APIService', () => ({
  apiService: {
    get: jest.fn(),
  },
}));

jest.mock('@/utils/camelCaseKeys', () => ({
  transformContact: (payload: unknown) => payload,
}));

// eslint-disable-next-line import/first
import { apiService } from '@/services/APIService';

describe('contact reducer', () => {
  it('should return the initial state', () => {
    expect(reducer(undefined, { type: 'unknown' })).toEqual({
      ids: [],
      entities: {},
    });
  });

  it('should handle clearAllContacts', () => {
    const initialState = {
      ids: [1],
      entities: { 1: contact },
    };
    expect(reducer(initialState, clearAllContacts())).toEqual({
      ids: [],
      entities: {},
    });
  });

  it('should add a single contact', () => {
    const action = addContact(contact);
    const state = reducer(undefined, action);
    expect(state.entities[contact.id]).toEqual(contact);
  });

  it('should add all the contacts', () => {
    const contacts = [contact];
    const action = addContacts({ contacts });
    const state = reducer(undefined, action);
    expect(state.entities[contact.id]).toEqual(contact);
  });

  it('should update the contacts presence', () => {
    const initialState = {
      ids: [1],
      entities: { 1: contact },
    };
    const action = updateContactsPresence({ contacts: { 1: 'offline' } });
    const state = reducer(initialState, action);
    expect(state.entities[contact.id]?.availabilityStatus).toEqual('offline');
  });

  it('should not update the contacts presence if the contact availability status is the same', () => {
    const initialState = {
      ids: [1],
      entities: {
        1: {
          ...contact,
          availabilityStatus: 'online' as AvailabilityStatus,
        },
      },
    };
    const action = updateContactsPresence({ contacts: { 1: 'online' } });
    const state = reducer(initialState, action);
    expect(state.entities[contact.id]?.availabilityStatus).toEqual('online');
  });
});

describe('fetchContactById', () => {
  const runThunk = async (contactId: number) => {
    const dispatch = jest.fn();
    const thunk = fetchContactById(contactId);
    return thunk(dispatch, () => ({}), undefined);
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('fetches the full record and upserts it over the meta.sender snapshot', async () => {
    const freshContact = { ...contact, phoneNumber: '+966500000001', email: 'fresh@example.com' };
    (apiService.get as jest.Mock).mockResolvedValueOnce({ data: { payload: freshContact } });

    const action = await runThunk(contact.id);

    expect(apiService.get).toHaveBeenCalledWith(`contacts/${contact.id}`);
    expect(action.type).toBe(fetchContactById.fulfilled.type);

    const state = reducer({ ids: [contact.id], entities: { [contact.id]: contact } }, action);
    expect(state.entities[contact.id]?.email).toBe('fresh@example.com');
  });

  it('rejects silently so the existing snapshot stays on screen', async () => {
    (apiService.get as jest.Mock).mockRejectedValueOnce(new Error('network down'));

    const action = await runThunk(contact.id);

    expect(action.type).toBe(fetchContactById.rejected.type);
  });
});
