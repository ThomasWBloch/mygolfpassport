import AuthInput from '@/components/auth/AuthInput';

type Props = {
  value: string;
  onChangeText: (text: string) => void;
};

/**
 * "Year of birth" for the age gate (onboarding and the age screen). A plain
 * 4-digit field rather than a year list: it's neutral (doesn't reveal the
 * 16+ cutoff, which a list starting at a certain year would) and quicker
 * than scrolling ~60 years. Validate with parseBirthYear (lib/profile.ts).
 */
export default function BirthYearInput({ value, onChangeText }: Props) {
  return (
    <AuthInput
      label="Year of birth"
      value={value}
      onChangeText={(t) => onChangeText(t.replace(/\D/g, '').slice(0, 4))}
      placeholder="YYYY"
      keyboardType="number-pad"
      maxLength={4}
    />
  );
}
