# Licence

resoFlow is free software: you can redistribute it and/or modify it under the terms of the **GNU General Public License** as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.

resoFlow is distributed in the hope that it will be useful, but without any warranty; without even the implied warranty of merchantability or fitness for a particular purpose. See the [full licence text](https://github.com/debadutta-patra/resoFlow/blob/main/LICENSE).

## This documentation

The documentation text and the figures in it are licensed under [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/), separate from the code.

You may copy, adapt and redistribute them for any purpose, including commercially, provided you give appropriate credit, link to the licence, and indicate whether changes were made. A suitable attribution is:

> resoFlow documentation, Debadutta Patra, CC BY 4.0, https://github.com/debadutta-patra/resoFlow

Code samples in the documentation are part of the software and stay under GPL-3.0. Every figure is generated from simulated data by the scripts in the repository; figures are not derived from any third-party dataset.

## Third-party software

resoFlow builds on, among others: [ChemEx](https://github.com/gbouvignies/ChemEx), [nmrglue](https://www.nmrglue.com/), [lmfit](https://lmfit.github.io/lmfit-py/), FastAPI, SQLAlchemy, Celery, WeasyPrint, React, Plotly and [Mol*](https://molstar.org/). Each is distributed under its own licence. NMRPipe is not included with resoFlow: its optional image is built on your machine from the [official download](https://www.ibbr.umd.edu/nmrpipe/). [spex](https://github.com/debadutta-patra/spex) is built into the API image, and its viewer into the web app. [MathJax](https://www.mathjax.org/), which draws the equations in this documentation, is under the Apache License 2.0; [its licence](https://github.com/debadutta-patra/resoFlow/blob/main/docs/javascripts/mathjax-3.2.2/LICENSE.txt) is next to it.

resoFlow uses Redis 7.4 as its job queue. Redis 7.4 is not under an open-source licence but, at your choice, under the Redis Source Available License 2.0 (RSALv2) or the Server Side Public License v1 (SSPLv1). An install from source downloads it, PostgreSQL and the other programs from their own publishers.

The [offline bundle](../administration/offline-install.md) that you can make for your own machines contains these programs, so it also carries [their licences](https://github.com/debadutta-patra/resoFlow/tree/main/deploy/licenses) and a list of their sources. The licences of the JavaScript packages in the web app are in `/third-party-licenses.txt` of a running resoFlow.
