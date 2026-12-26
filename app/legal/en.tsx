import { Link } from "react-router";

import { REFUND_DAYS } from "~/credits/pack";
import { PAID_ROASTS_PER_HOUR } from "~/domain/limits";
import { REMINDERS_BEFORE_PAUSE } from "~/reminder/pause";
import { ContactLink, MAINTAINER } from "./contact";

// Written for English readers; it promises the same things as pt.tsx.

export const Privacy = () => (
  <>
    <p>
      justwrite is a writing practice site run from Brazil by {MAINTAINER}, who is responsible for your data. You can
      download, correct, and delete it yourself <Link to="/conta">on your account page</Link>.
    </p>

    <h2>The short version</h2>
    <ul>
      <li>Other users can read only what you publish.</li>
      <li>
        Roasts are written by a language model, a program that reads and writes text. To get one, the version you submit
        for a roast is sent to Anthropic or Cloudflare.
      </li>
      <li>There are no ads, no selling of data, and no tools that follow you around the web.</li>
    </ul>

    <h2>What we store</h2>
    <ul>
      <li>
        <strong>From GitHub:</strong> your account number, username, name, and the date the account was created.
        The date decides whether you get the welcome credits.
      </li>
      <li>
        <strong>From Google:</strong> your account number and name.
      </li>
      <li>
        <strong>Your email address:</strong> the one GitHub or Google confirmed the last time you signed in. It lets us
        recognize that both sign-ins belong to the same person and send the emails described below.
      </li>
      <li>
        <strong>What you write:</strong> drafts, submitted versions, the roasts you get, your votes and comments on
        roasts, and the reasons you give when you report a piece or ask for a review. For each piece, we also keep whether the draft was
        started with an active plan.
      </li>
      <li>
        <strong>How you use your account:</strong> your language, your answer to the daily reminder, how many
        reminders you got since your last visit, your plan, credits earned, bought, and spent, the pieces you published,
        and the themes you gave up.
      </li>
      <li>
        <strong>What you buy:</strong> the date and time, amount, whether you used Pix or a card, number of credits, Stripe’s
        payment number, and any refunds. For a plan, also which one, the period paid for, and its number at Stripe. Your
        card or Pix details stay with Stripe.
      </li>
      <li>
        <strong>Technical logs:</strong> the IP address, browser, page requested, and time of each visit. We use them to
        find errors and stop abuse, and they’re gone within 7 days.
      </li>
    </ul>
    <p>
      We never see your password, and we don’t keep access to
      your GitHub or Google account.
    </p>

    <h2>The emails you get</h2>
    <p>
      The reminder with the theme of the day comes only if you turn it on, and each one has a link to turn it off. It
      pauses after {REMINDERS_BEFORE_PAUSE} emails in a row without a visit to the site. We don’t track whether you open an email. Other
      than that, we write only when something important about your account changes, like the terms. There are no ads in
      our emails, and other users never see your address.
    </p>

    <h2>Who can read your writing</h2>
    <p>
      Drafts and roasts aren’t shown to other users. A published piece can be read by anyone with an account who has
      written for the same theme or given it up. You choose whether it carries your name or stays anonymous, and you can
      make it private again at any time.
    </p>
    <p>
      The person who runs the site has technical access to the database, including private pieces and who wrote the
      anonymous ones. That access is used only to fix a problem, review a report, handle a request from you, or comply
      with the law.
    </p>

    <h2>Who receives your data</h2>
    <ul>
      <li>
        <strong>Cloudflare</strong> hosts the site, its database, and the technical logs, and delivers our emails. When Anthropic can’t answer,
        it also runs the backup models that write roasts, DeepSeek and GLM. The companies that made those two models
        don’t receive your writing.
      </li>
      <li>
        <strong>Anthropic</strong> receives the title, text, and theme when you ask for a roast. It also receives a
        public piece that someone reported, for a first review. Your account details aren’t included.
      </li>
      <li>
        <strong>Stripe</strong> handles credit purchases and plan billing. It receives what you fill in on the payment page or what your
        digital wallet sends, such as your name, email, and address, plus the amount and your justwrite account number,
        under <a href="https://stripe.com/privacy">its own privacy policy</a>. It
        doesn’t receive your writing.
      </li>
      <li>
        <strong>GitHub and Google</strong> learn that you signed in to justwrite. They don’t receive your writing.
      </li>
    </ul>
    <p>
      Under their terms, <a href="https://www.anthropic.com/legal/commercial-terms">Anthropic</a> and{" "}
      <a href="https://developers.cloudflare.com/workers-ai/platform/data-usage/">Cloudflare</a> may not train models on
      what justwrite sends them. Anthropic deletes it within 30 days, but may keep anything its systems flag as a rules
      violation for up to 2 years. Cloudflare may keep a copy of the models’ answers for up to 7 days.
    </p>
    <p>
      The database is in North America, and these companies may process data in other countries too. The site can’t work
      without them. Beyond that, we hand over data only when the law requires it.
    </p>
    <p>
      Data from Google is used only to sign you in, recognize your account, show your name, and send the emails described above. It isn’t sold, used for ads, or used to train
      models.
    </p>

    <h2>Automated decisions</h2>
    <p>
      A roast decides whether a version met the theme’s constraints, and only a version that met them all can be
      published. If you disagree with a roast, ask for another while the piece is open. When someone reports a piece, an
      automated review can take it down if the abuse is clear. If it’s yours, ask for a review on the piece’s page: a
      person decides, and the result shows up there.
    </p>

    <h2>Cookies</h2>
    <p>
      We use only the cookies the site needs: one keeps you signed in, one lasts a few minutes while you sign in, and
      one remembers your language for a year. If your connection drops, what you’re writing is also kept in your browser
      until it’s saved.
    </p>

    <h2>How long we keep it</h2>
    <p>
      We keep your account and your writing until you delete them. What you delete leaves the site right away but can
      remain in backups for up to 30 days.
    </p>
    <p>
      When you delete a piece you had submitted, we keep only its theme and the dates of its submissions and roasts, with nothing you
      or the roast wrote, to count limits and credits. When you <Link to="/conta">delete your account</Link>, we keep
      the GitHub or Google account number, the deletion date, the month the welcome credits were granted, and how many
      free roasts were requested that day. That way nobody gets the same credits twice.
      We also keep your purchases, no longer linked to the deleted account, because sellers must by law keep a record of
      their sales.
    </p>

    <h2>Your rights</h2>
    <p>
      You can do these yourself, right away:
    </p>
    <ul>
      <li>
        download a copy of your data, correct your name, and delete your account,{" "}
        <Link to="/conta">on your account page</Link>;
      </li>
      <li>delete a piece or make a public one private again, on the piece’s page.</li>
    </ul>
    <p>
      If you’ve lost access to your account or have another question about your data, write to <ContactLink />. You can
      also complain to the <a href="https://www.gov.br/anpd/pt-br">Brazilian data protection authority</a> or the one
      where you live.
    </p>
    <p>
      Under Brazilian law (LGPD), we process your account, writing, roasts, and purchases to provide the service you asked for.
      Technical logs, report reviews, and credit controls rely on our legitimate interest in keeping the site safe.
    </p>

    <h2>Age</h2>
    <p>justwrite is for people 18 and older. If you’re younger, please don’t create an account.</p>

    <h2>Changes</h2>
    <p>When this policy changes, so does the date at the top. We’ll also announce important changes on the site.</p>
    <p>
      In December 2026, we started keeping your email address and offering the daily reminder. Before that, we kept
      only a code computed from the address. Yours is stored the next time you sign in or when you turn the reminder on.
      That same month, we started selling credits and keeping a record of purchases.
    </p>
  </>
);

export const Terms = () => (
  <>
    <p>
      These terms apply to everyone who uses justwrite, a writing practice site run by {MAINTAINER}. By signing in, you
      agree to them. The <Link to="/privacidade">privacy policy</Link> explains what happens to your data.
    </p>

    <h2>Who can use it</h2>
    <p>
      You need to be 18 or older and sign in with your own GitHub or Google account. You’re responsible for what happens
      under your account.
    </p>

    <h2>Your writing is yours</h2>
    <p>
      justwrite doesn’t take any rights to what you write. You only allow the site to store your pieces, send them to
      the language models that write roasts and review reports, and show other users the ones you publish. That last
      permission ends when you make the piece private again.
    </p>
    <p>
      Submit only what you wrote or have the right to use. Other people’s pieces remain theirs, so ask the writer before
      you copy or repost one.
    </p>

    <h2>What you can’t publish</h2>
    <p>Fiction is free to be dark. But don’t publish a piece that:</p>
    <ul>
      <li>sexualizes children or teenagers;</li>
      <li>attacks people for their race, religion, gender, sexual orientation, disability, or origin;</li>
      <li>threatens, harasses, or defames a real person;</li>
      <li>exposes someone’s personal data;</li>
      <li>encourages the reader to hurt themselves;</li>
      <li>is advertising, a scam, or a copy of someone else’s work.</li>
    </ul>
    <p>Don’t try to get around the site’s limits, get into someone else’s account, or bring the service down.</p>

    <h2>Reports</h2>
    <p>
      Anyone who can read a public piece can report it, and the writer won’t know who did. An automated review takes
      down clear abuse. If yours is taken down, you can ask for a review on its page, once, and a person decides whether
      it goes back up. Serious or repeated abuse can cost you your account.
    </p>

    <h2>Roasts</h2>
    <p>
      Roasts are written by language models, not people. They’re meant in good fun, and they can be wrong. Take what
      helps and leave the rest.
    </p>

    <h2>Free roasts and credits</h2>
    <p>
      You get one free roast a day, as long as the site hasn’t reached its daily limit. Each extra roast takes 1 credit,
      and you get it back if the roast fails. New accounts may get welcome credits, with a monthly limit across the site.
    </p>

    <h2>Buying credits</h2>
    <p>
      The <Link to="/creditos">credits page</Link> shows the price, the number of credits, and who is selling them before
      you pay through Stripe. For now, we sell only in Brazil. Credits reach your balance when Stripe confirms the
      payment.
    </p>
    <ul>
      <li>
        You can change your mind up to {REFUND_DAYS} days after you pay, for any reason, on the credits page. If you
        haven’t used any credits, you get back everything you paid. If you’ve used some, you get back what you paid for
        the ones left, and they come off your balance.
      </li>
      <li>Used credits aren’t refunded, because each one paid for a roast you received.</li>
      <li>
        Credits you buy don’t expire, can’t be moved between accounts, and can’t be exchanged for money once the refund
        period ends. A price change applies only to new purchases.
      </li>
      <li>Deleting your account deletes your credits. If you want a refund, ask for it first.</li>
      <li>If the site shuts down, you get back the value of the credits you bought and didn’t use.</li>
    </ul>

    <h2>Plans</h2>
    <p>
      When plans are on sale, the <Link to="/creditos">credits page</Link> shows each plan’s price and what it includes before you pay through
      Stripe, by card or Pix Automático. For now, we sell only in Brazil.
    </p>
    <ul>
      <li>
        You’re billed automatically every month until you cancel, on the credits page. After you cancel, the plan lasts
        until the end of the month you paid for.
      </li>
      <li>
        You can change your mind up to {REFUND_DAYS} days after you subscribe, for any reason, on the same page. You get
        back what you paid minus the days you used, counting the day you ask, and the plan ends right away.
      </li>
      <li>
        A plan’s roasts are good only on their day: they’re used after the free one and before your credits, and they
        don’t carry over. The same limit of {PAID_ROASTS_PER_HOUR} paid roast requests an hour applies.
      </li>
      <li>While your plan lasts, you can write for past themes. When it ends, you can still send the drafts you started as a subscriber, but not start new ones for themes more than 72 hours old.</li>
      <li>
        Your plan lasts to the end of the month you paid for and comes back once next month’s payment is confirmed.
        With Pix Automático, your bank only
        debits about 3 days after the due date, and up to 6 if it has to retry: even when you pay on time, you go without
        the plan for those days each month. The days without the plan aren’t added later: the
        month still counts from its due date.
      </li>
      <li>
        When you switch plans, you pay for a month of the new one, which starts right away, and get money back for the
        days you didn’t use on the old one.
      </li>
      <li>A price change applies only to new plans. A disputed or refunded payment ends the plan.</li>
      <li>Deleting your account cancels your plan, and the paid days left are lost. If you want a refund, ask for it first.</li>
      <li>If the site shuts down, billing stops and you get back the value of the paid days left.</li>
    </ul>

    <h2>Theme deadlines</h2>
    <p>
      Each theme has a deadline for your first submission. After that, you have 24 hours to send new versions and ask
      for roasts. Giving up a theme to read what others wrote can’t be undone.
    </p>

    <h2>The site can break or change</h2>
    <p>
      justwrite is a small project, and free use is offered as is. The site can go down or lose data, so keep a copy of anything that
      matters to you. If the site is going to shut down, we’ll say so beforehand so you can copy your writing.
    </p>

    <h2>Leaving</h2>
    <p>
      You can stop using the site whenever you like and{" "}
      <Link to="/conta">download your data and delete your account</Link>, with everything you wrote. Questions about
      these terms: <ContactLink />.
    </p>

    <h2>Law and changes</h2>
    <p>
      Brazilian law applies, and nothing here takes away rights the law gives you. When these terms change, so does the
      date at the top. We’ll also announce important changes on the site.
    </p>
  </>
);
