# ExpoOS

**The open-source operating system for events.**

## Why we built ExpoOS

When we started organizing [Funded Expo](https://fundedexpo.com), we expected to pick an event management platform and get back to planning the event. Then we saw the prices.

Every commercial option we looked at cost more than we could justify for our event. We were happy to pay for good software. What frustrated us was how much of the event budget we’d have to spend just to get the tools our team needed.

We looked at self-hosted software. We explored ways to piece together a system from other tools. None of the alternatives worked well enough for us, so we decided to build our own.

We’re building ExpoOS in the open because the next team facing that same decision should have a better starting point. If you’re organizing an event, you can run ExpoOS yourself, adapt it to the way your team works, and share what you learn along the way.

## Where we are today

ExpoOS is in early development. Here’s what works today.

- Email and password signup and sign-in, optional email verification, and password recovery for verified accounts
- Two-factor authentication with an authenticator app and recovery codes
- Account security settings, including the ability to sign out on other devices
- A protected dashboard with a collapsible sidebar, command search, and light, dark, and system themes

## Where we’re headed

Our long-term goal is to run events with **10,000+ attendees** on ExpoOS. We want to support the whole event, from opening registration and coordinating exhibitors to checking people in and printing badges when the doors open.

One question we want to design around is what happens when thousands of people arrive in the same hour. Can volunteers find a registration quickly, correct a name, and get someone through the door without holding up the line?

Those event workflows and that scale are still ahead of us. We haven’t tested ExpoOS at 10,000 attendees yet.

## Run locally

You’ll need Node.js 22, Bun, and a dedicated PostgreSQL database.

1. Install dependencies and create your local configuration.

   ```sh
   bun install --frozen-lockfile
   cp .env.example .env
   ```

2. Set `DATABASE_URL` in `.env` to your PostgreSQL connection string. Generate a private secret and paste the output into `BETTER_AUTH_SECRET`.

   ```sh
   openssl rand -hex 32
   ```

3. Apply the database migrations and start the app.

   ```sh
   bun run db:deploy
   bun run dev
   ```

4. [Create an account](http://localhost:3521/sign-up), then open the [dashboard](http://localhost:3521/admin/dashboard/overview) or [account security settings](http://localhost:3521/admin/dashboard/account).

### Email and production settings

Set `ZEPTOMAIL_TOKEN` and `ZEPTOMAIL_FROM_ADDRESS` for verification and password recovery emails. Confirm delivery works before setting `AUTH_REQUIRE_EMAIL_VERIFICATION=true`. Password reset links go to verified addresses only.

For production, set `BETTER_AUTH_URL` to the exact HTTPS origin of your deployment. Configure your reverse proxy to supply a trusted `X-Real-IP` header.

## Help build ExpoOS

We welcome contributions from event organizers, developers, and companies running events of their own.

- **Organizers and event staff** — Open an issue describing a problem you’ve faced. Tell us how many people attended, what your team was trying to do, and where things slowed down.
- **Developers** — Fork the repository, make your changes, and open a pull request. Include the problem you solved and how you tested it. Run `bun run check` for lint, type checks, and tests, and `bun run build` for a production build.
- **Teams using ExpoOS** — If you build something another event could use, please send it back as a pull request so we can review it and merge it into ExpoOS.

See the [contributor guide](CONTRIBUTING.md) for issue reports, local development, and pull requests. For larger changes, start a discussion in an issue so we can work out the approach together.

## Credits and license

ExpoOS is built by **Ajay Pathak**, **[The Trusted Prop](https://thetrustedprop.com)**, **[Funded Expo](https://fundedexpo.com)**, and **Team Skillset Squad**.

Thank you to **[Kiran (Kiranism)](https://github.com/Kiranism)**, the original author of the shadcn dashboard theme we used as the foundation for ExpoOS.

ExpoOS is open source under the [MIT License](LICENSE). You can self-host it, modify it, use it commercially, and share your own version. Keep the copyright and permission notices in copies or substantial portions of the software as the license requires.

If you’re comfortable giving us a public credit, a simple **“Powered by ExpoOS”** on your event website or in your app would mean a lot to us. That public credit is entirely optional.
