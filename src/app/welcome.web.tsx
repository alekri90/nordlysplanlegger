import { Redirect } from 'expo-router';

/** On the web the front page is the welcome screen, so signing out and old links end up there. */
export default function Welcome() {
  return <Redirect href="/" />;
}
