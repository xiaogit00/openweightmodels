import Link from 'next/link';
import { LegalShell } from '@/components/legal';
import { getCurrentUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Terms of Service — OpenWeightModels',
  description: 'The rules for using OpenWeightModels.',
};

const UPDATED = '22 October 2026';

export default async function TermsPage() {
  const user = await getCurrentUser();

  return (
    <LegalShell
      title="Terms of Service"
      updated={UPDATED}
      handle={user?.handle ?? null}
      signedIn={user !== null}
    >
      <section>
        <p>
          These terms are an agreement between you and{' '}
          <strong>[legal entity name]</strong> (&ldquo;we&rdquo;, &ldquo;us&rdquo;) for
          using OpenWeightModels. By creating an account, publishing a Comparison or
          posting in a Discussion, you accept them.
        </p>
      </section>

      <section>
        <h2>1. What the service is</h2>
        <p>
          OpenWeightModels is a public forum for side-by-side comparisons of open-weight
          and frontier model outputs. Anyone can read the Board and published
          Comparisons. Writing requires an account.
        </p>
      </section>

      <section>
        <h2>2. Your account</h2>
        <ul>
          <li>
            You sign in with a single-use email link. There is no password, and your email
            address is never shown publicly.
          </li>
          <li>
            You choose a unique <strong>handle</strong> on first sign-in. Everything you
            publish is attributed to that handle.
          </li>
          <li>
            You must be old enough to enter a binding contract in your jurisdiction
            (<strong>[minimum age]</strong>) and must not be barred from using the service
            under applicable law.
          </li>
          <li>
            You are responsible for activity on your account. Tell us at{' '}
            <strong>[contact email]</strong> if you believe it has been compromised.
          </li>
        </ul>
      </section>

      <section>
        <h2>3. Your content</h2>
        <ul>
          <li>
            You keep ownership of the Prompts, the replies you supply and the Discussion
            you post, and of the Annotations you write.
          </li>
          <li>
            By publishing, you grant us a non-exclusive, worldwide, royalty-free licence to
            store, display, reproduce and distribute that content on the service, so we can
            show it on the Board and to readers. This licence ends for content you delete,
            except where the Privacy Policy says a tombstone or a published Comparison
            remains.
          </li>
          <li>
            You confirm you have the right to post what you upload, and that it does not
            infringe anyone else&rsquo;s rights.
          </li>
        </ul>
      </section>

      <section>
        <h2>4. Generated Responses</h2>
        <p>
          Generated Responses are produced by third-party model providers using the
          Comparison&rsquo;s Prompt. They can be wrong, offensive or out of date, and they
          do not represent our views. A Comparison is an observation about model output,
          not a recommendation or a benchmark.
        </p>
        <p>
          We send the Prompt to the provider to generate a Response. A reply you supplied
          yourself is not sent. Providers process the Prompt under their own terms.
        </p>
      </section>

      <section>
        <h2>5. Acceptable use</h2>
        <p>You must not:</p>
        <ul>
          <li>
            post harassment, hate speech, sexual content involving minors, threats,
            spam, malware or content that violates the law;
          </li>
          <li>impersonate another person, or misrepresent who wrote a Response;</li>
          <li>
            scrape, overload or probe the service, bypass quotas, or attempt to access
            drafts, Jobs, admin surfaces or other accounts you do not own;
          </li>
          <li>upload content you do not have the rights to share.</li>
        </ul>
      </section>

      <section>
        <h2>6. Moderation</h2>
        <p>
          Signed-in readers can report a Comparison, comment or Annotation. Admins can
          hide reported content, take a Comparison down, and suspend an account that
          breaks these terms. A suspended account can still read, but cannot write. We
          keep an internal audit record of these actions so they stay attributable.
        </p>
      </section>

      <section>
        <h2>7. Copyright and other complaints</h2>
        <p>
          Send copyright or other rights complaints to <strong>[contact email]</strong>{' '}
          with the content link, what is infringed and your contact details. We may remove
          content while we review it.
        </p>
      </section>

      <section>
        <h2>8. Ending your use</h2>
        <p>
          You can delete your account at any time from <Link href="/account">Account</Link>.
          Published work stays under an anonymous attribution, and private drafts are
          deleted; the <Link href="/privacy">Privacy Policy</Link> explains exactly what happens.
          We may suspend or remove an account that breaks these terms or creates legal or
          security risk.
        </p>
      </section>

      <section>
        <h2>9. Availability, disclaimers and liability</h2>
        <p>
          The service is provided &ldquo;as is&rdquo;. We do not promise uninterrupted
          availability or that generated content is accurate. To the extent the law
          allows, we exclude implied warranties and are not liable for indirect or
          consequential loss. <strong>[Liability cap and jurisdiction-specific wording to
          be set by counsel.]</strong>
        </p>
      </section>

      <section>
        <h2>10. Changes and governing law</h2>
        <p>
          We may update these terms; material changes will be announced on the service
          before they take effect. These terms are governed by the laws of{' '}
          <strong>[jurisdiction]</strong>, and disputes go to{' '}
          <strong>[courts or arbitration]</strong>.
        </p>
        <p>
          Questions: <strong>[contact email]</strong>. See also the{' '}
          <Link href="/privacy">Privacy Policy</Link>.
        </p>
      </section>
    </LegalShell>
  );
}
