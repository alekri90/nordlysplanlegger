import { Redirect } from 'expo-router';

/** The concerts are listed with the festivals. */
export default function Concerts() {
  return <Redirect href="/festivaler?vis=konserter" />;
}
