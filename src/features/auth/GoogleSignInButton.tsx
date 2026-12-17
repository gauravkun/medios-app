// Native stub. Google sign-in is web-only for now; see GoogleSignInButton.web.tsx.
type Props = { onCredential: (idToken: string) => void; onError?: (msg: string) => void };
export function GoogleSignInButton(_: Props) {
  return null;
}
