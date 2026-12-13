<script lang="ts">
    let { children } = $props();
    import { page } from '$app/state';
    let currentPath = $derived(String(page.url.pathname));
</script>
<div>
    <nav>
        <a class="hoverUnderline" href="/" class:active={currentPath === '/'}>Listen</a>
        <a class="hoverUnderline" href="/archive" class:active={currentPath === '/archive'}>Archive</a>
        <a class="hoverUnderline" href="/about" class:active={currentPath === '/about'}>About</a>
    </nav>
    <main>
        {@render children()}
    </main>
</div>

<style>
    div{
        display:flex;
        flex-direction:row;
        gap: var(--tSize3);

        nav {     
            display:flex;
            flex-direction:column;
            gap:0.4rem;
            justify-content:center;
            align-items:flex-start;
            height:calc(100vh - (2*var(--bodyPadding)));

            position: sticky;
            top: var(--bodyPadding);

            :nth-child(1) {
                transform: rotate(-8deg);
            }
            :nth-child(2) {
                margin-left: 0.2rem;
            }
            :nth-child(3) {
                transform: rotate(8deg);
            }

            a{
                color:var(--offWhite);
            }

            a.active {
                color: white;
            }
        }

        main {
            width: 100%;
        }
    }

    @media (max-width: 54rem) {
        div {
            display: flex;
            flex-direction: column;
            gap: 0; /* spacing now lives inside the nav */

            nav {
                display: flex;
                flex-direction: row;
                gap: 1rem;
                align-items: baseline;
                width: 100%;

                box-sizing: border-box;
                height: calc(1.375rem + 2 * var(--bodyPadding));
                padding-top: var(--bodyPadding);
                padding-bottom: var(--bodyPadding);

                /* pull the nav up into the body padding so its initial
                position is the same as before */
                margin-top: calc(-1 * var(--bodyPadding));

                position: sticky;
                top: 0;
                z-index: 100000;

                background-color: var(--black);

                a {
                    transform: rotate(0deg) !important;
                    margin-left: 0 !important;
                }
            }
        }

        main {
            min-height: calc(100svh - 1.375rem - (3 * var(--bodyPadding)));
            position: relative;
        }
    }

</style>