import { describeApiError } from '../errorUtils';

const axiosLike = (status: number) => ({
  response: { status },
});

describe('describeApiError', () => {
  it('maps a 401 to the localized session-expiry message', () => {
    expect(describeApiError(axiosLike(401))).toBe(
      'Your session has expired. Please sign in again.',
    );
  });

  it('maps a 403 to the same session message', () => {
    expect(describeApiError(axiosLike(403))).toBe(
      'Your session has expired. Please sign in again.',
    );
  });

  it('never returns a raw Axios error string', () => {
    const raw = new Error('AxiosError: Request failed with status code 401');
    expect(describeApiError(raw)).not.toContain('AxiosError');
    expect(describeApiError(raw)).not.toContain('status code');
  });

  it('maps non-auth failures to the generic error message', () => {
    expect(describeApiError(axiosLike(500))).toBe('Error');
    expect(describeApiError(axiosLike(404))).not.toContain('session');
  });

  it('handles plain errors and unknown values without throwing', () => {
    expect(typeof describeApiError(new Error('boom'))).toBe('string');
    expect(typeof describeApiError(undefined)).toBe('string');
    expect(typeof describeApiError('random failure')).toBe('string');
  });
});
