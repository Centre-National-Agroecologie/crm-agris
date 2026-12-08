# Base de données d'agriculteurs

Spécifications pour un outil de gestion d’une base de données d’agriculteurs et de terrains d’expérimentation.

**Objectifs :** 

* Gérer une liste d’agriculteurs qui ont des choses intéressantes à documenter, pour les solliciter quand on a un nouveau projet, ou bien quand on veut faire des expérimentations.  
* On a besoin d’une saisie très rapide et simple pour que la flemme ne l’emporte pas sur l’intérêt de saisir les infos  
* On veut garder la mémoire des intéractions (historique des modifications et des événements)

## Fermes

### Fiche ferme

* Fiche signalétique avec nom, nom de la ferme, contact \- dans certains cas, les contacts ne seront pas directement accessibles. Ce n’est pas grave, tant qu’on sait qui a le contact (via l’historique)  
* On peut avoir plusieurs contacts (agriculteurs) sur une ferme  
* Position sur la carte de France  
* Mini description (très rapidement éditable)  
* Ateliers (aka otex \- cumulables, autocomplétés)  
* Cultures (autocomplétés, tirés de la liste des cultures dans Triple Performance)  
* Caractéristiques et leviers mis en œuvre (autocomplétés, tirés de triple performance mais modifiables)  
* Parc matériel (autocomplété)  
* Taille de la ferme (ha)  
* UTH  
* Élevages (ex : Brebis, Vaches allaitantes)  
* Sol  
* Particularités  
* Liens (page triple performance, site de la ferme, articles divers, …)  
* Conseillers en lien  
* Projets (sur lesquels on a travaillé avec cet agri)  
* Historique des interactions (cet historique est complété automatiquement et on peut ajouter des éléments manuellement), avec date, auteur, texte  
* Status : on doit pouvoir indiquer que la ferme ne doit plus être sollicitée (par exemple parce qu’elle n’existe plus)

### Création d’une fiche

L’interface de création doit être très rapide. Les champs qu’on veut retrouver seront :

* Nom de la ferme  
* Nom, prénom, tél, email (d’un ou de plusieurs contacts)  
* Adresse avec reconnaissance automatique du point GPS  
* Nom d’un contact grâce à qui on a eu cette fiche (autocomplété si existant ou créé à la volée sinon). Si le contact n’existe pas on demande son tel et email au passage  
* Petit texte expliquant d’où vient l’info (sera stockée dans l’historique)  
* Toutes les informations de la fiche, avec un maximum d’auto-complétion

### Recherche

Recherche multicritère avec scroll infini, export excel et carto.  
Les différents ateliers, parc matériel, élevages, caractéristiques, etc… s’affichent sous la forme de tags avec nb de résultat mis à jour selon les critères sélectionnés.  
Dans la liste on veut le nom de la ferme, du contact, le département, les ateliers.

## Conseillers

Les conseillers sont les contacts grâce à qui on peut contacter les agriculteurs.

Recherche

* Recherche multicritères (y compris sur les agris) avec carto  
* Liste avec date de dernière interaction, nombre d’agris

Fiche d’un conseiller

* Fiche signalétique avec nom et contact  
* Liste des réseaux et structures dont fait partie le conseiller (sous forme de tags clicables auto-complétés)  
* Liste des agriculteurs qu’il connaît (avec une carto).  
* Historique des interactions (cet historique est complété automatiquement et on peut ajouter des éléments manuellement), avec date, auteur, texte  
* Projets (sur lesquels on a travaillé avec ce conseiller)  
* Possibilité d’ajouter un agriculteur à partir de la fiche du conseiller  
* Status : on doit pouvoir indiquer que le conseiller ne doit plus être sollicité (par exemple parce qu’il n’existe plus)

NB : certains conseillers peuvent être aussi des agriculteurs

## Structures

On doit pouvoir créer des structures (lycées agricoles, chambres, instituts techniques, CFPPA, etc…) auxquelles sont rattachés des conseillers et des agriculteurs.

Tous les liens entre structures, conseiller et agriculteurs doivent pouvoir être faits dans la fiche de l’un ou l’autre. Un agriculteur peut faire partie de plusieurs structures et avoir des relations avec plusieurs conseillers (relations n-n)

## MCP

* Nous utilisons Claude en interne, il faut que claude puisse lire, chercher, écrire et mettre à jour des infos dans l’outil. Le MCP permettra par exemple d’importer des agriculteurs à partir de leur fiche triple performance ou d’un excel, ou à partir de notre historique d’emails, etc…

## Synchronisation hubspot

* Nous utilisons hubspot en interne. La fiche d’une personne affiche les données présentes dans hubspot (nom, email, téléphone, adresse : rue, code postal, commune, pays), trouvées par une recherche sur le nom et le prénom. L’utilisateur peut choisir de reprendre ces valeurs de hubspot pour mettre à jour la fiche (l’adresse se reprend d’un bloc).
* Si la personne n’existe pas dans hubspot, l’utilisateur peut y créer le contact à partir de la fiche du CRM.
* Quand la fiche d’une personne est modifiée dans le CRM et que la fiche hubspot n’a pas les mêmes infos, on propose à l’utilisateur de compléter la fiche hubspot.
* Les imports via le MCP ne modifient rien dans hubspot : les mises à jour se font à la main, depuis la fiche du CRM.
* La fiche hubspot conserve le lien vers la fiche du CRM, pour la retrouver facilement.

## Dédoublonnage

Un interface permettra d’identifier les fermes en doublon, sur la base de numéros de téléphone, nom, email, point GPS

Pour chaque proposition, on peut décider de fusionner la fiche, ou bien de refuser la fusion (auquel cas on doit garder en base que les deux fiches sont bien distinctes et qu’il ne faut pas proposer de fusion).

Quand on fusionne, l’historique doit être fusionné, et pour toutes les infos restantes il faut pouvoir choisir ce qu’on garde

## Ajout d’informations

Une recherche spéciale permet de chercher toutes les fermes pour lesquelles il nous manque des informations : 

* Adresse  
* Téléphone  
* Email  
* Etc…

La liste permet de compléter directement sans avoir à cliquer les informations manquantes, avec un seul bouton enregistrer.

## Gestions des utilisateurs, connexion

L’accès au système se fait par connexion via Google workspace uniquement

## Architecture

* Architecture sous astro / bun  
* Environnement de développement sous docker, avec Apache/Php, Mysql8, DBGate, mailpit, etc.  L’url sera [agris.dev.centre-national-agroecologie.fr](http://agris.dev.centre-national-agroecologie.fr), [dbgate.dev.centre-national-agroecologie.fr](http://dbgate.dev.centre-national-agroecologie.fr), etc…  
* Tests  
* Mails via SMTP (nous utilisons le SMTP de brevo)  
* Déploiement via docker sur notre vps. Un script de déploiement en production doit mettre à jour l’image docker (pull) puis faire les migrations

