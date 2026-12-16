import { User as UserIcon } from 'lucide-react';
import type { NameParts } from '@/lib/nameParts';

interface NameFieldsProps {
  value: NameParts;
  onChange: (parts: NameParts) => void;
  /** Defaults for the resident self-registration page. */
  autoComplete?: boolean;
  requiredMark?: boolean;
}

/**
 * The four separate name inputs (first / middle / last / suffix) shared by
 * every registration and profile form. First and last name are required;
 * middle name and suffix are optional. Layout stays responsive on phones.
 */
export default function NameFields({ value, onChange, autoComplete = false, requiredMark = true }: NameFieldsProps) {
  const set = (k: keyof NameParts) => (e: React.ChangeEvent<HTMLInputElement>) =>
    onChange({ ...value, [k]: e.target.value });

  const ac = (kind: 'given-name' | 'additional-name' | 'family-name' | 'honorific-suffix') =>
    autoComplete ? kind : 'off';

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div>
        <label htmlFor="firstName" className="block text-sm font-medium text-gray-700 mb-1">
          First Name {requiredMark && <span className="text-primary-600">*</span>}
        </label>
        <div className="relative">
          <UserIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            id="firstName"
            type="text"
            value={value.firstName}
            onChange={set('firstName')}
            className="input-field pl-9"
            placeholder="Juan"
            required
            autoComplete={ac('given-name')}
          />
        </div>
      </div>
      <div>
        <label htmlFor="lastName" className="block text-sm font-medium text-gray-700 mb-1">
          Last Name {requiredMark && <span className="text-primary-600">*</span>}
        </label>
        <input
          id="lastName"
          type="text"
          value={value.lastName}
          onChange={set('lastName')}
          className="input-field"
          placeholder="Dela Cruz"
          required
          autoComplete={ac('family-name')}
        />
      </div>
      <div>
        <label htmlFor="middleName" className="block text-sm font-medium text-gray-700 mb-1">
          Middle Name <span className="text-gray-400 font-normal">(optional)</span>
        </label>
        <input
          id="middleName"
          type="text"
          value={value.middleName}
          onChange={set('middleName')}
          className="input-field"
          placeholder="Santos"
          autoComplete={ac('additional-name')}
        />
      </div>
      <div>
        <label htmlFor="suffixName" className="block text-sm font-medium text-gray-700 mb-1">
          Suffix <span className="text-gray-400 font-normal">(optional)</span>
        </label>
        <input
          id="suffixName"
          type="text"
          value={value.suffixName}
          onChange={set('suffixName')}
          className="input-field"
          placeholder="Jr., Sr., III"
          autoComplete={ac('honorific-suffix')}
        />
      </div>
    </div>
  );
}
