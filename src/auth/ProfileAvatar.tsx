import { PlayerHead } from '../players/PlayerList';
import { ClerkProfileAvatar } from './ClerkProfileAvatar';
import './profile-avatar.css';

export function ProfileAvatar({ name, src, minecraft, loading, skinSrc }: {
  name: string; src?: string; minecraft?: boolean; loading?: 'eager' | 'lazy'; skinSrc?: string;
}) {
  return <span className="profile-avatar" aria-hidden="true">
    {minecraft ? <PlayerHead key={name} name={name} loading={loading} skinSrc={skinSrc} /> : <ClerkProfileAvatar name={name} src={src} />}
  </span>;
}
