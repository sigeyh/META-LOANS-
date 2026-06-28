const PAYHERO_API_URL = 'https://backend.payhero.co.ke/api/v2';

// Read credentials from env — the Basic Auth token is pre-built
const AUTH_TOKEN = import.meta.env.VITE_PAYHERO_AUTH;
const CHANNEL_ID = parseInt(import.meta.env.VITE_PAYHERO_CHANNEL_ID) || 6770;

/**
 * Trigger an M-Pesa STK Push via PayHero.
 * @param {object} params
 * @param {number} params.amount   - Amount in KES
 * @param {string} params.phone    - Customer phone e.g. "0712345678"
 * @returns {Promise<object>}      - PayHero API response
 */
export const initiateSTKPush = async ({ amount, phone }) => {
  // Normalise phone to 254XXXXXXXXX
  const normalised = phone.replace(/^0/, '254').replace(/^\+/, '');

  const payload = {
    amount,
    phone_number: normalised,
    channel_id: CHANNEL_ID,
    external_reference: `METALOAN_${Date.now()}`,
    callback_url: 'https://backend.payhero.co.ke/api/v2/payments', // update with real webhook if available
    provider: 'm-pesa',
  };

  const response = await fetch(`${PAYHERO_API_URL}/payments`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: AUTH_TOKEN,
    },
    body: JSON.stringify(payload),
  });

  const data = await response.json();

  if (!response.ok) {
    console.error('PayHero error:', data);
    throw new Error(data?.message || 'Payment initiation failed');
  }

  return data; // contains checkout_request_id for polling
};

/**
 * Poll the status of an STK push.
 * @param {string} checkoutRequestId
 */
export const checkPaymentStatus = async (checkoutRequestId) => {
  const response = await fetch(
    `${PAYHERO_API_URL}/transaction-status?checkout_request_id=${checkoutRequestId}`,
    {
      method: 'GET',
      headers: { Authorization: AUTH_TOKEN },
    }
  );
  const data = await response.json();
  if (!response.ok) throw new Error(data?.message || 'Status check failed');
  return data;
};
