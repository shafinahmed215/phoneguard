export function bufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlToBuffer(base64url: string): ArrayBuffer {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = base64.length % 4 === 0 ? '' : '='.repeat(4 - (base64.length % 4));
  const binary = atob(base64 + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export async function startPasskeyRegistration(optionsJSON: any) {
  if (!window.PublicKeyCredential) {
    throw new Error('WebAuthn passkeys are not supported in this browser.');
  }

  const publicKey: PublicKeyCredentialCreationOptions = {
    ...optionsJSON,
    challenge: base64UrlToBuffer(optionsJSON.challenge),
    user: {
      ...optionsJSON.user,
      id: base64UrlToBuffer(optionsJSON.user.id)
    },
    excludeCredentials: (optionsJSON.excludeCredentials || []).map((c: any) => ({
      ...c,
      id: base64UrlToBuffer(c.id)
    }))
  };

  const credential = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential | null;
  if (!credential) {
    throw new Error('Passkey creation was cancelled.');
  }

  const response = credential.response as AuthenticatorAttestationResponse & {
    getTransports?: () => string[];
  };

  return {
    id: credential.id,
    rawId: bufferToBase64Url(credential.rawId),
    type: credential.type,
    authenticatorAttachment: (credential as any).authenticatorAttachment || undefined,
    clientExtensionResults: credential.getClientExtensionResults(),
    response: {
      clientDataJSON: bufferToBase64Url(response.clientDataJSON),
      attestationObject: bufferToBase64Url(response.attestationObject),
      transports: response.getTransports ? response.getTransports() : []
    }
  };
}

export async function startPasskeyAuthentication(optionsJSON: any) {
  if (!window.PublicKeyCredential) {
    throw new Error('WebAuthn passkeys are not supported in this browser.');
  }

  const publicKey: PublicKeyCredentialRequestOptions = {
    ...optionsJSON,
    challenge: base64UrlToBuffer(optionsJSON.challenge),
    allowCredentials: (optionsJSON.allowCredentials || []).map((c: any) => ({
      ...c,
      id: base64UrlToBuffer(c.id)
    }))
  };

  const credential = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential | null;
  if (!credential) {
    throw new Error('Passkey authentication was cancelled.');
  }

  const response = credential.response as AuthenticatorAssertionResponse;

  return {
    id: credential.id,
    rawId: bufferToBase64Url(credential.rawId),
    type: credential.type,
    authenticatorAttachment: (credential as any).authenticatorAttachment || undefined,
    clientExtensionResults: credential.getClientExtensionResults(),
    response: {
      clientDataJSON: bufferToBase64Url(response.clientDataJSON),
      authenticatorData: bufferToBase64Url(response.authenticatorData),
      signature: bufferToBase64Url(response.signature),
      userHandle: response.userHandle ? bufferToBase64Url(response.userHandle) : undefined
    }
  };
}
