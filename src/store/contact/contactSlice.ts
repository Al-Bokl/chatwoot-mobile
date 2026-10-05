// This slice is responsible for managing the contacts in the store. It is used to add, update, and remove contacts.
// Whenever there is a new conversation/notification, the contacts are added to the store.
// It also manages the availability status of the contacts
import { createSlice, createEntityAdapter, createAsyncThunk } from '@reduxjs/toolkit';
import { Contact } from '@/types/Contact';

import { apiService } from '@/services/APIService';
import { transformContact } from '@/utils/camelCaseKeys';

export const contactAdapter = createEntityAdapter<Contact>();

const initialState = contactAdapter.getInitialState({});

/**
 * Freshens one contact from the server (`GET contacts/:id`), the same refetch
 * the web contact page does on open. Contacts otherwise enter the store only
 * as `meta.sender` snapshots from conversation payloads, so a screen opened
 * from the chat header would show stale phone/email/attributes until a
 * `contact.updated` event happens to arrive. Failures are silent: the screen
 * keeps rendering the snapshot it already has.
 */
export const fetchContactById = createAsyncThunk(
  'contact/fetchContactById',
  async (contactId: number) => {
    const response = await apiService.get<{ payload: unknown }>(`contacts/${contactId}`);
    return transformContact(response.data.payload);
  },
);

const contactSlice = createSlice({
  name: 'contact',
  initialState,
  reducers: {
    clearAllContacts: contactAdapter.removeAll,
    addContacts: (state, action) => {
      const { contacts } = action.payload;
      contacts.map((contact: Contact) => {
        contactAdapter.upsertOne(state, contact);
        return contact.id;
      });
    },
    addContact: (state, action) => {
      const contact = action.payload as Contact;
      if (contact) {
        contactAdapter.upsertOne(state, contact);
      }
    },
    removeContact: contactAdapter.removeOne,
    updateContact: (state, action) => {
      const contact = action.payload as Contact;
      if (contact) {
        contactAdapter.upsertOne(state, contact);
      }
    },
    updateContactsPresence: (state, action) => {
      const { contacts } = action.payload;
      Object.values(state.entities as Record<string, Contact>).forEach(entity => {
        const contactId = entity.id;
        const newAvailability = contacts[contactId] || 'offline';
        if (entity.availabilityStatus !== newAvailability) {
          entity.availabilityStatus = newAvailability;
        }
      });
    },
  },
  extraReducers: builder => {
    builder.addCase(fetchContactById.fulfilled, (state, action) => {
      const contact = action.payload as Contact;
      if (contact?.id) {
        contactAdapter.upsertOne(state, contact);
      }
    });
  },
});

export const {
  clearAllContacts,
  updateContact,
  addContacts,
  addContact,
  removeContact,
  updateContactsPresence,
} = contactSlice.actions;

export default contactSlice.reducer;
